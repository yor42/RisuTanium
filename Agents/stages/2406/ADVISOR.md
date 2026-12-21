PROCEED WITH CHANGES: keep the audience rule, the in-record binding and the three persisted keys, but drop the bind-time suppression move (make left-out entries follow the chat), record bind provenance, and split bind-later out of S2.

# Advisor challenge: hybrid memory audiences (#2406, #2413, #2408)

Dispatch `hybridmem-advisor-1`, 2026-12-21. Trigger: standing use (expensive-to-reverse plan before implementation; Tier 2, critical contracts). Product rulings MC-14490 to MC-14498 are taken as fixed.

## Summary

- The plan's shapes are additive and readable by older builds. Three of them are fine as written (workspace `config.memory`, the casual switch, in-record `assistantId`).
- One mechanism is unsafe as designed: the bind step writes two different persisted units (the conversation record and the memory container) and the save pass reads them at different times, so a commit can hold the moved suppressions without the binding. Verified by reading the codec, not by running it.
- The move is avoidable. A suppression's owner is always the owner of its conversation, so it is derived data. Entries keyed by conversation alone follow the chat through bind (and through any later unbind) with no write.
- Three points need the maintainer (listed under Open items). One of them (memory laundering through replies) affects S1's scope.
- Blocking for S2 Gate 1: decide the suppression mechanism (change 1, or its fallback). Not blocking S1 except Open item Q-A.

## ROOT CAUSE

The suppression record carries its owner (`assistantId + conversationId + rawHash`, `memoryModel.ts:8-9`, `memorySources.ts:28-30`). In every rule of the plan a source chat has exactly one owner and a reader only ever sees chats of its own owner (PLAN.md:66-67), so that field always equals the owner of the conversation. It is a copy of `record.assistantId`. Bind-later is the first operation that changes the original, so the plan has to update the copy (`moveCasualSuppressions`), and the copy lives in a different persisted unit.

Consequences, each source-backed:

1. Torn commit. A save pass reads conversations first and the config root last, with yields in between: `encodeFront(db, encoder)` at `store2/codec/scoped.ts:590` (conversations at `split.ts:1898`), yields at `scoped.ts:597, 690, 707, 712, 725`, then `finishTree` at `scoped.ts:745`, which reads the config root live (`split.ts:2378`, `configOf` at `split.ts:2009-2018`). `utilityMemory` is a config-root member (`database.svelte.ts:1036`); conversations are their own pages (`manifest.ts:130`). A bind step that runs during one of those yields is committed as: memory container after the move, conversation still unbound. If the process dies before the next pass (ordinary on Android in the background), the stored state is an unbound chat whose left-out messages are no longer left out of the casual pool, plus entries under an assistant the chat is not bound to. PLAN invariant 8 ("either both ... or neither") holds in memory only.
2. Wrong cap reasoning. PLAN.md:126 says no count cap applies to the move because the total does not grow. The cap is per array (`suppressSource` counts readable entries of `suppressed`, `memoryStore.ts:200-206`; PLAN.md:114 gives the casual array its own cap). A move can push `suppressed` past 1000, after which every assistant's "Forget this" is refused with `limit`. No test row covers it.
3. Loss on assistant delete. Moved entries carry `assistantId`, so `removeAssistantMemory` drops them (`memoryStore.ts:347-348`), while the chat stays, read-only (`assistantLifecycle.ts:27-28`). Any later build that lets such a chat be used again finds its left-out marks gone.
4. Bind gains refusals that exist only because of the move: `memory-locked`, the byte-cap `limit`, T27, M25.

## MISSED INSIGHT

1. "Left out of memory" is a property of a message of a chat, not of an owner. The plan's own casual entry shape (`{v, conversationId, rawHash, turnId?, at}`, PLAN.md:111) already has no owner. If that list is read as "applies to this conversation, whoever owns it now", MC-14498 item 1 ("they move to the assistant's list") is satisfied by a derived view (entries whose chat is bound to A), and the move, its atomicity, its caps and its refusals disappear. The codebase already uses this pattern for the same reason: a reminder card's outcome is derived from the reminder list, never from the stored card state (`reminderCards.ts:9-10`), so its two units need not agree.
2. `usedMemory` is provenance, not only display data. It is the only record of which replies were written with which recalled sources. That is the "invalidation after edits or removals" part of MC-13234: a reply that restated a source stays a source itself (`memoryEligibility.ts:58, 70` admit pre-boundary assistant turns). Two effects the plan does not name:
   - Laundering across walls. A personal chat P recalls W2 text (W2 chats-out on); P's reply is a personal-pool source; W with personal-in on recalls P's reply (PLAN.md:68-69 allow it). Invariant 6 holds for turns, not for what replies restate.
   - "Forget this" on X leaves replies that used X recallable.
   Neither needs solving in this batch, but both are only solvable later if the provenance is complete from the first build in which cross-place recall exists. Trimming (MC-14498 item 6) makes a member partial without saying so, and S1 ships cross-place recall before S3 writes any provenance.
3. "Audience" already has a persisted meaning on the item side: the note field `audience: 'private'` ("a shared audience would be its own store and kind", `memoryModel.ts:5-7, 28, 146`) and the recall gate `audience.kind !== 'private'` (`memoryRecall.ts:26-30, 108`). The plan reuses the word for the asking side (owner + place). The Shared Board needs both at once (who asks; who an item is for).

## RECOMMENDED STRATEGY (ranked; cost now versus later)

### 1. Make the new left-out list conversation-keyed and drop `moveCasualSuppressions` (S2). Highest value.

- Keep the plan's entry shape; name the container key for what it is (a per-chat left-out list, not "casual"). Read rule: an entry applies to its conversation for whichever owner the chat has now. An assistant owner consults the existing `suppressed` (unchanged) and this list; the casual owner consults this list.
- Keep `suppressSource`/`suppressed` as the writer for chats that are bound when "Forget this" is tapped, so older builds keep honouring those. Only forgets on unbound chats go to the new list.
- The lists are views: the assistant's list is its `suppressed` entries plus new-list entries whose chat is bound to it; the profile list shows new-list entries whose chat is unbound. Decide where an entry shows when its chat is bound to an assistant that no longer exists, so nothing is invisible while it counts toward the cap. `AssistantExcluded.svelte:27, 36-40` already joins against the conversation list for titles.
- Since the list now affects assistant recall, a non-array value should make the container inert like `notes` and `suppressed` (`memoryModel.ts:204-208`), not a casual-only unreadable part. That removes the partial-unreadable state.
- Removed from the plan: `moveCasualSuppressions`, the `memory-locked` and bind-time `limit` refusals, T27, M25, half of T31, the cross-unit half of invariant 8. Bind becomes a single-unit write.
- Trade-off to flag (Open item Q-B): a build older than S2 that opens this data ignores the new list, so for a chat bound later it would let the assistant recall messages left out while the chat was unbound. Under the plan's move, an older build honours them. MC-350 requires forward reading and no downgrade; the plan's own stricter bar is a safe default when an older build ignores a key (invariant 9).
- Cost now: negative (about 60-90 non-test lines and two test groups fewer; a small view join added). Cost later: the key name and its "casual only" meaning are frozen by the first Android write; changing the meaning then needs a migration plus the move code kept forever.
- Fallback if Q-B is answered "older builds must honour them": keep assistant-keyed entries but copy, never move. Add the assistant-keyed copies and keep the casual entries (they are inert once the chat is bound). The torn state is then harmless (the unbound chat is still covered by its casual entries). The copy grows data, so it takes the cap check and can refuse a bind; fix the cap statement and add the test row.

### 2. Record bind provenance in the same record write (S2 bind writer).

- An additive record key written by `bindConversationAssistant` beside `assistantId`: when the bind happened and which turn was last at that moment. No reader in this batch.
- Why: after bind nothing distinguishes a chat bound at creation from one bound later, and pre-bind replies (written with no persona and, with casual on, with casual-pool text in context) become indistinguishable from the assistant's own. Any later unbind, any "handover/authorship" use (MC-13234) and any cleanup of a wrong bind needs that boundary. `usedMemory.owner` recovers it only for turns that happened to recall something.
- Cost now: one key, one test; reword invariant 8 and mutant M11 ("touches only `assistantId` and this marker"). Cost later: unrecoverable for every chat bound before it exists.
- In-record mutation itself is right; do not introduce a separate binding record. `readAssistantBinding` is the single reader with 9 call sites (`homeHybrid.ts:31`, `startupResume.ts:94`, `assistantLifecycle.ts:56`, `memoryEligibility.ts:36`, `memorySources.ts:55`, `runCommands.ts:148`, `scheduleRunTarget.ts:23, 43`, `utilityConversation.svelte.ts:2685`); a side record would need a join at each, would recreate the cross-unit tear, and an older build would run the chat as unbound and write turns into it.
- What a later unbind would meet, so the plan can state it: the key must be deleted, not nulled (a present non-string reads `unreadable`, `conversationModel.ts:114-119`); assistant-era replies would enter the casual pool unless the marker of this change exists; with change 1 the left-out marks follow automatically.

### 3. Make a trimmed `usedMemory` say it is trimmed, and pin the forward rules (S3).

- Store, in the member, that items were dropped (or the untrimmed count). MC-14498 item 6 forbids listing trimmed items, not recording that the list is partial. Showing anything from it is a later product choice.
- Pin in `readUsedMemory` and T43: an item with an unknown kind is skipped and the member still reads as a list (this is what lets a board item kind arrive without `v: 2`); unknown keys inside a known item are kept; an unknown owner kind reads `newer`. Note this deliberately differs from `readReminderCards`, where one malformed card makes the member `newer` (`reminderCards.ts:85-90`).
- State what `storedAssistantTurn` does with a member it cannot read: pass it through as an ordinary unknown key (today's behaviour, `conversationModel.ts:382-398`), never trim or drop it.
- Spell the stored owner the way the same subsystem already persists an assistant reference (`assistantId`, as in `MemoryAuthor` and the suppression record, `memoryModel.ts:22, 40-48`), not a second spelling (`id`).
- Cost now: a boolean or count, three test rows. Cost later: partial members are indistinguishable from complete ones forever; the unknown-kind rule cannot be tightened or loosened once turns exist.

### 4. Split S2 into S2a (casual pool) and S2b (bind-later); run S2b last.

- S2 is the largest stage (PLAN.md:288-290) and holds two unrelated critical contracts: new container keys, and the first mutation of a record's binding with effects on schedules, speech, open-chat state and the picker. A rejection on one holds the other.
- With change 1, S2b does not touch the memory container, and S3 depends only on S2a. Order: S1, S2a, S3, S2b. T46's "gone after bind of the source chat" row and the bind half of T31 move to S2b. This follows gates.md:88 (risky tail as its own gated stage, safe work first).
- Do not merge S1 into anything and do not cut S3: S1 is the privacy-boundary change and deserves a review of only that.
- Cost now: one more PR and Gate 2 (opus) round, smaller each. Cost later: none; this is process only.

### 5. Rename the asking-side type; keep "audience" for the item side (S1).

- Call `{ owner, place }` the reader (or asker), and keep `askingConversationId` out of it (it is a per-call exclusion; `sourceNow` already drops it, PLAN.md:74).
- Cost now: a word in the plan. Cost later: a rename across three merged stages and their tests, at the moment the board design needs both concepts.

### Assessment of the points not changed

- Workspace `config.memory {v, personalIn, chatsOut}`: sound. Config mutators spread the stored object (`workspaceConfig.ts:378-380`), the workspace record and the conversations are encoded in the same synchronous front step (`split.ts:1897-1898`) so a switch and the chats it governs cannot tear, the workspace zip carries no config (0 matches for config/memory in `workspaceZip.ts`), and a board-into-workspace or per-owner refinement is an added key. Absent and unreadable both read off, which is the safe side.
- `casualChats {v, on, at}`: sound.
- Owner + place as the long-lived model: the smallest that fits the eight rulings, and it is in-memory only, so being wrong costs a refactor, not a migration. Its only expensive projections are the three persisted ones covered by changes 1 to 3. Optional: write the rule as "the source's pool is among the reader's readable pools" (two total functions) rather than an ordered checklist, so a new owner or place adds a case instead of a branch.
- Trimming rule: correct and cheap. An item is about 130 bytes and at most 32 are stored (`MAX_RECALL_COUNT`, `memoryModel.ts:74`), against a 16 KiB minimum turn limit (`conversationLimits.ts:30`), so it bites only when the reply itself is at the limit.

## NEXT INVESTIGATION (decidable branches)

1. Torn commit, confirm by execution (designer or opus-reviewer, before S2 Gate 1). Drive a real store2 pass with a yield hook that performs a two-unit write (one conversation record, one `utilityMemory` replacement) between the front step and the finish, then read the committed tree.
   - Committed tree has the memory change without the record change: confirmed; change 1 or its fallback is required.
   - Both or neither: the ordering claim is wrong for the pass the loop runs; record which encode path the loop uses, and the move may stay (changes 2 to 5 still apply, and the cap statement still needs fixing).
2. Authority gained at bind. Folder grants are scoped to a subject of kind `assistant` (`folderGrants.ts:25`, delete step at `folderGrants.ts:521-541`). I found no production caller that opens a run under that subject for a Utility or Hybrid send (0 non-test matches for a call of `openFolderRun`; it may be reached through a module object).
   - If a send of a bound chat runs under the assistant's remembered grants: a chat bound later starts running old, possibly file-derived, content under them; the bind confirm must name it and the reviewer is told "security enforcement" as a changed contract (Open item Q-C).
   - If not wired yet: record it as a condition on the ticket that wires it.
3. Host-stored replies waiting for import at bind time (`importScheduledPair`, `conversationStore.ts:385`): a reply produced for the unbound chat and imported after the bind lands in a bound chat. Check whether the arm-hash change (`scheduleRunTarget.ts:22-35`) already prevents the import.
   - Prevented: nothing to do. Not prevented: refuse bind while such a reply is pending, or accept it as history (it is the same class as pre-bind turns once change 2 exists).

## DO NOT

- Do not keep the move as a two-unit write and call it atomic: the save pass reads the two units at different points.
- Do not put unbound-chat entries into `suppressed` with a stand-in assistant id: an older build would list and delete them as that assistant's (`entryCarriesAssistant`, `memoryModel.ts:224-226`).
- Do not add a separate binding record, and do not use `null` for "unbound": see change 2.
- Do not add a `req` token for bind: it would make the chat read-only on older builds (`conversationModel.ts:164-168`), a worse outcome than reading it as bound.
- Do not let `usedMemory` be bounded together with the reply or reach a prompt builder (the plan already forbids both; they are the two mistakes that would turn display data into a cost on the reply).
- Do not solve reply laundering inside S1 with a new mechanism; decide Q-A first.

## Open items for the maintainer (product trade-offs; not decided here)

- Q-A (affects S1 scope). Replies can carry recalled text across the workspace wall (W2 to personal to W) and survive "Forget this". Accept as a named limitation, or keep the option to close it later? If the option is wanted, the write side of `usedMemory` (member plus the fit rule, no UI) should land with S1 so that no cross-place reply exists without provenance, and the member should record whether it used sources from another place (unrecoverable once a source chat is deleted).
- Q-B. With change 1, a build older than S2 would let an assistant recall messages that were left out before the chat was bound. Accept (no downgrade under MC-350), or require the copy fallback?
- Q-C. Bind consequences the confirm does not name: deleting the assistant later makes the chat read-only (`assistantLifecycle.ts:27-28`), which an unbound chat was never exposed to; and, depending on investigation 2, the chat starts using the assistant's saved folder permissions.

## UNCERTAINTY

- The torn commit is traced by reading `encodeScopedParts`, `encodeFront`, `finishTree` and `configOf` at 61a0982e7. I did not trace which encode path each save-loop pass type calls, nor whether a pass yields on every platform state (`saveLoop.ts:1609-1663` shows yields can be skipped). Not executed. Investigation 1 settles it.
- That a reply restates recalled text is model behaviour, inferred; the eligibility of the reply as a source is read from code.
- No orphan cleanup exists today for entries of deleted chats (`deleteConversation`, `conversationStore.ts:543-551`, does not touch memory; the list shows them as a deleted chat, `AssistantExcluded.svelte:97`). S3 adds the first production writer of suppressions (`suppressSource` has no caller today: 0 non-test call sites), so the 1000-entry cap becomes reachable. Existing behaviour, not a finding against the plan; worth one line in S3's risks.
- A stored legacy answer `include` was given when workspace chats were categorically excluded; S1 widens what it covers to workspace chats inside the same workspace. The outward direction has its own confirm (MC-14498 item 4). I did not find a ruling on the inward widening and did not treat it as a blocker (MC-12897 item 5 is open).
- The repository `PLAN.md` (40716 bytes) and the scratch copy in `%TEMP%\hybridmem\PLAN.md` (40605 bytes) differ in size; I read the repository one, as briefed, and did not diff them.

## Evidence

- Scope read (worktree `C:/Projects/RisuAI/.claude/worktrees/hybridmem`, origin/main 61a0982e7, untracked: `Agents/mc/hybridmem.md`, `Agents/stages/2406/`): `Agents/stages/2406/SIZING.md`, `PLAN.md`, `Agents/mc/hybridmem.md` (whole); `Maintainer-Context.md` entries MC-350, MC-12897, MC-13232, MC-13234, MC-13265, MC-13362 to MC-13365 (heads); `memory/memorySources.ts`, `memory/memoryRecall.ts`, `assistants/memoryModel.ts`, `assistants/memoryLifecycle.ts`, `assistants/assistantLifecycle.ts`, `conversations/memoryEligibility.ts`, `conversations/reminderCards.ts`, `conversations/conversationLimits.ts`, `schedules/scheduleRunTarget.ts` (whole); ranges of `assistants/memoryStore.ts`, `conversations/conversationStore.ts`, `conversations/conversationModel.ts`, `utilityConversation.svelte.ts`, `workspace/workspaceConfig.ts`, `storage/store2/codec/split.ts`, `codec/scoped.ts`, `storage/store2/saveLoop.ts`, `mcp/folder/folderGrants.ts`, `mcp/folder/folderApproval.ts`, `lib/Utility/memory/AssistantExcluded.svelte`, `assistantMemoryView.ts`.
- Not read: `SURVEY.md`, `GRILL.md`, the test files, `saveEncoder.ts`, `workspacePolicy.ts`, `importTree.ts`, the UI hosts. Enumerations: `readAssistantBinding(` non-test call sites, raw 10 matches, 9 call sites listed plus the definition, COMPLETE for `src/**` excluding `*.test.ts`.
- No command executed any application code; all behaviour claims are from reading source. No repository file was written.
