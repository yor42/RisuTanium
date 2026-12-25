STATUS: PLAN READY

Plan r3 for #2699, Tier 2, critical contract (persisted read and write with two writers). It replaces r2 in full and answers Gate 1 round 1 (`g1-r1.md`). Base `66924a127`; every `file:line` is on it. Short paths: `ff/` = `src/ts/storage/store2/fastForward/`, `store2/` = `src/ts/storage/store2/`, `codec/` = `store2/codec/`, `conv/` = `src/ts/process/utility/conversations/`, `ws/` = `src/ts/process/utility/workspace/`, `mcp/` = `src/ts/process/mcp/`, `T/` = `src/ts/storage/tests/store2/`.

Terms: *base* is the acknowledged encoding, *mine* this page's live data, *theirs* the peer's tree. To *park* is to stop saving with today's reload prompt.

## Summary
- A conversation both pages changed becomes a row in the existing dialog. Mine: this page's object stays. Theirs: the existing take. Both: the existing take plus a copy of mine, with its forget marks, directly before the original.
- A workspace list only the peer changed is taken whole (MC-16344), at once, also while a reply here uses it (MC-16349). It is taken only if this page's list still encodes to exactly the acknowledged units; any local difference parks (MC-16345).
- Unchanged workspaces keep this page's own objects. Changed ones are built by the boot's own assembly, so a take gives nothing a reload would not. Servers the peer turned off are cut off in running replies.
- Two gaps fixed because the new flows reach them: the open view keeps an old assistant after a take, and an open hook-rule form is cleared by any workspace list change.
- No format change, no migration, no `commit.ts`, `saveLoop.ts` or `server.cjs` edit. Three new `en.ts` strings, 7 locales.
- Changed from r2: one wait decision for every conversation the peer touched, which closes F1; guard entries only for workspace files that have a digest, which closes F2 and F3; OQ3 closed. The full list is under "Changes from r2".
- No open product question.

## Requirements and scope
- In: MC-16340 to MC-16344 and MC-16346 to MC-16349 (product rulings).
- Out: a rule for workspaces both pages changed. MC-16345 is a scope cut, so this plan only keeps today's park; the follow-up issue is filed with the PR.
- Kept: converge without asking (MC-15121), wait while busy (MC-15122; not for workspaces, MC-16349), edit wins over delete (MC-15260, MC-15263), placeholders by reference (MC-15261), peer order (MC-14674), dialog rules (MC-2028, MC-2033, MC-2034).
- "Both pages changed" includes a saved id that both hold and base does not (answer S1).
- MC-14666 and MC-15262 deferred this work to #2699 and are background.

## Changes from r2
| Part | Change | Why |
|---|---|---|
| S1 step 2 | New: one wait decision per id, before the cases split | F1 |
| S1 step 3 | r2 steps 2 and 3 in one. The check for a stopping reply moved behind the converge | r2 checked it first, so a conversation that converges at once today would have waited |
| S4 step 7, W7 | Guard entries for file units with a digest only; W7 says what is not covered | F2, F3 |
| W3, S4, Open items | OQ3 closed | MC-16349 |
| Tests | New C-R14, C-G5, W-R19; C-R6 and W-R8 more exact | Closure rows of F1 to F3 |
| Mutants | New M39 to M42; M12 names C-R14 too | same |
| Risks, premises | R10, R11, P12 to P15 | same |

Everything else is r2's text.

## Approach and stages
One PR.

| Slice | Content | Needs | Files shared with |
|---|---|---|---|
| S1 | Merge and answers | none | S3, S4: `ff/prepare.ts`; S3: `ff/conversationMerge.ts` |
| S2 | Dialog text, open view | the S1 label type | none |
| S3 | Forget marks follow the copy | S1 | S4: `ff/index.ts`, `ff/prepare.ts` |
| S4 | Workspace take | none by logic; after S1 and S3 because of shared files | S1, S3 |
| S5 | Hook-rule form keeps its text | none | none |

Order: S1, S2, S3, S4, S5. S2 and S5 touch files no other slice touches, so either may move. S1 alone does not type-check, because `conflictLabelText` switches over the label kinds; S2 follows it directly.

### S1: merge and answers (`ff/conversationMerge.ts`, `ff/prepare.ts`, `ff/chatCopy.ts`, `ff/records.ts`)
1. The merge input gains `collect: boolean`, `answers: ConflictAnswers | undefined`, `newId: () => string`; the result gains `{ kind: 'conflict', conflicts: ConflictRecord[] }`. `prepare.ts:1145-1160` passes `collect`, `input.answers`, `input.newId ?? v4` and pushes the rows into its own `conflicts`, as `prepare.ts:1563` does for a character. `parked('conversations')` stays the reason when the page cannot ask.
2. **One wait decision per id (F1).** Today three branches each have their own busy check (`:328`, `:366`, `:384`) and the both-added branch has none. They become one check. The loop then runs in this order:
   - placeholder-only ids, conversations the peer left alone, and a base unit without a digest: as today;
   - two cases leave before the check, as today: both pages deleted it, and only this page holds it with no base record (the ordinary new conversation, often with a reply running);
   - the check: wait if `busy(id) || (mine === undefined && unwinding(id) && (base !== null || tombstoned(id)))`;
   - then the cases: take, drop, keep mine, or step 3.

   A stopping reply alone (`unwinding`) is not added to the check for a conversation this page holds: today such a conversation is taken, dropped, kept or converged at once. It is asked for only in step 3d. Only one state changes: a busy conversation both pages added waits instead of parking.
3. **Both hold it and mine differs** (both changed it, `:342-359`; or both added it, `:381-383`, with an empty base list instead of the park). In this order:
   - a. Name every unit of the entry that is neither in `target.source` nor in `matchingUnitBytesOf`. If any is missing, add it to `needed` and continue. A unit that is present and does not assemble still parks.
   - b. Assemble theirs. If `sameContent`, converge exactly as today.
   - c. If `!collect`, `PARK`.
   - d. If `host.unwinding(id)`, add to `waitIds` and continue: the stopped reply can still settle a turn into the version being asked about.
   - e. Build the record and call `answerFor`. No answer: add to `asked`, leave the slot as mine. `mine`: nothing taken, no guard entry. `theirs` or `both`: `taken`, `unchanged = offered`, `guardReplaced(base)`, `convergedGuardEntries(...)` (`:358-364`). `both` also records `copies.set(id, mine)`.

   The doc comment of `unwinding` in `prepare.ts:66-70` names only the tombstone case; add this one.
4. `needed` is declared before the id loop, so step 3a and `:399-411` share it.
5. Precedence stays park, wait, need, then conflict, then ok. The conflict return comes after placement, so nothing is asked that could not be applied.
6. Copies go in after `placed` is complete. Titles in use are the string titles of every readable placed item. For each `both` id, insert `{ kind: 'fresh', id: newId, value: { id: newId, record: { ...mine.record, title }, turns: mine.turns } }` directly before the placed original and add the new title to the set. `mine` is the plain-JSON item of `normalizeConversations`, so every record and turn key travels.
7. Page limit (MC-16348): count one copy for every both-changed row, whatever its answer. If `placed.length + rows <= params.maxPages` it fits, because every page holds at least one entry. Otherwise measure with `groupConversationPages` over `worstCaseEntry` (held items by their stored entry), as `pagesFit` does (`conv/conversationStore.ts:212-220`). If it does not fit, `PARK` before asking.
8. The copy goes through `conversationsStep` as an ordinary `fresh` place. It gets no `taken` hook, so the view stays on the original (MC-16342).
9. `chatCopy.ts`: `conversationCopyTitle(title, held)` with the marker rule and numbering of `copyNameFor` (shared base strip). It cuts the base so that base plus suffix is at most `TITLE_MAX` code points, and trims, so an empty title gives `(Copy)`. `copyNameFor` output is unchanged.
10. `records.ts`: label `{ kind: 'conversation', title: string, subject: ConversationSubject | null }`, where the subject is `{ kind: 'character' | 'group', name: string | null }` and `name: null` means no slot holds the id. Record id `conversation:<id>`; choices mine, theirs, both; `keepBoth: 'copy'`; `preselect: 'both'`; `legacy: 'conversations'`. No `restorePoint`.
11. The subject is derived from mine's record and `db.characters` with `sideChatSubjectOf` and, when there is no side-chat key, `irisHistoryClassOf` (`conv/sideChat.ts`; pure, no `DBState`). General and unreadable give `null`.

### S2: dialog text and open view (`store2/ui/peerUi.ts`, `en.ts`, 7 locales, `utilityConversation.svelte.ts`)
1. `conflictLabelText` gains the `conversation` case (table below). Names and titles go through `shownName`; an empty title shows `utility.history.untitled`.
2. `rowOf` uses the conversation note when `label.kind === 'conversation'`. `PeerConflicts.svelte` is unchanged.
3. `reloadOpenConversation` (`utilityConversation.svelte.ts:2933-2943`) also sets `assistantId` from the record with the expression of `:2991`. Correct the `showRecordOf` comment that says no writer changes the assistant after creation; `bindConversationAssistant` does.

What the row says (MC-16346 settles the character case; the rest follows `ConversationHistory.svelte` `subjectText`):

| Conversation | Row |
|---|---|
| Ordinary | `Conversation: {title}` |
| Side chat about a character, or an import of a character's Iris chat | `Side chat with {character}: {title}` with the character's name |
| Side chat about a group, or an import of a group's | the same string with the group's name |
| Its character or group has a blank name | the same string with `utility.sideChatUnnamed` |
| Its character is removed (an import whose holder is gone counts here, because its bucket does not say which kind it was) | the same string with `utility.sideChatRemovedCharacter` |
| Its group is removed (side chat only) | the same string with `utility.sideChatRemovedGroup` |
| General side chat, general import, unreadable key or marker | `Conversation: {title}`: there is no character to name |

Proposed strings (`en.ts`, block `store2Boot`):

| Key | Text |
|---|---|
| `peerRecordConversation` | `Conversation: {title}` |
| `peerRecordSideChat` | `Side chat with {character}: {title}` |
| `peerKeepBothConversation` | `The other tab's version stays here, and this tab's version is kept as a copy of the conversation.` |

Reused as they are: `peerConflictTitle`, `peerConflictApply`, `peerKeepMine`, `peerKeepTheirs`, `peerKeepBoth`, `peerSameForAll`, `utility.history.untitled`, `utility.sideChatUnnamed`, `utility.sideChatRemovedCharacter`, `utility.sideChatRemovedGroup`. `peerKeepBothCopy` is not reused, because it says "a copy of the chat". The `(Copy)` suffix stays untranslated, as for chats.

### S3: forget marks follow the copy (`ff/conversationMerge.ts`, `ff/prepare.ts`, `ff/conversationHost.ts`, `ff/index.ts`, `assistants/memoryStore.ts`)
1. `ConversationFastForwardHost.copied(from, to)` runs in `conversationsStep.after` before `taken`. It maps through `conversationHost.ts` and `index.ts:134-147` to a new `copyForgetMarks(from, to)` in `src/ts/process/utility/assistants/memoryStore.ts`.
2. It adds, in one assignment, each readable `suppressed` and `chatLeftOut` entry of `from` again with `conversationId: to`. The entry is spread, so unknown keys and `assistantId` travel. An inert container is left alone, because it feeds no recall.
3. **It checks no cap**, because a copy without its marks would let a forgotten message come back, against MC-16347. The caps are checked only by writers that add on request (`memoryStore.ts:206`, `:214`, `:297`, `:305`), a container over a cap is a legal state there, and `changeLegacyChoice` is the precedent for a write that must not fail on a cap. The growth is at most the original's own marks per copy. A later "forget" can then be refused as full, as at the cap today.
4. The hook runs before the same attempt plans its commit (`saveLoop.ts:2147-2200`) and every pass encodes the config, so the copy and its marks land in one commit.

### S4: workspace take (`ff/read.ts`, `ff/advancePrevious.ts`, `ff/prepare.ts`, `ff/index.ts`, `codec/split.ts`, `codec/assemble.ts`, `store2/saveEncoder.ts`, `store2/deferredPrevious.ts`, `ws/workspaceModel.svelte.ts`)
The list is taken or parked as a whole. Merging workspace by workspace belongs to the follow-up of MC-16345.

1. **Compare.** `codec/split.ts` exports `workspacesMatch(db, against, options)`. It runs `normalizeWorkspaces(db, false)` and `emitWorkspaces` on an `Encoder` over `against`, and compares the returned Ref keys, in order, with `against.objects.manifest.fixed.workspaces`. Any throw is false. `SaveEncoder` gains `workspacesMatch(db, against)`, which passes its `workspaceMemo` as `frontVerdictOf` does (`saveEncoder.ts:1711-1728`) and never adopts. `deferredPrevious.ts` forwards it.
2. **Read.** `loadWorkspaceUnits` in `ff/read.ts`, beside `loadConversationUnits` (`:131-185`) and called next to it: when the workspace key lists differ, load each record whose key is not base's `ws:<id>` key, then each of its files whose key is not base's `wsf:<id>:<fileId>` key. Each goes through `checkUnit` and `parkOfCheck`.
3. **Advance.** In `advancePrevious`, replace the throw (`:136-138`). An unchanged record keeps its unit, its file units and its extras from base. A changed or new record is parsed from the source and registered with `registerWorkspaceUnits` (`previousOfTree.ts:149-166`), its extras rebuilt as `previousOfTree.ts:274-279` does. Removed ones are dropped. With equal lists the branch stays as it is.
4. **Prepare.** Replace `prepare.ts:1133-1137`. When the lists differ: park `workspaces` if the host has no workspace seam or if `workspacesMatch(db, old)` is false. Otherwise build the new list in the peer's order:
   - an unchanged record is this page's live object, by reference;
   - a changed or new one is built by the per-record part of `assembleWorkspaces` (`codec/assemble.ts:232-254`), factored out and exported. A file whose key base holds under the same identity takes its text from this page's live file, and stays without text if that file has none; any other file reads the source.
5. **Apply.** One step assigns the new array through `Reflect.set`, with undo and a verify like `conversationsStep`: the same reference for kept workspaces, `sameJsonValue` for new ones. An empty peer list leaves `[]`, as a local delete of the last workspace does.
6. **Oracle.** `workspacesMatch(db, next)` after the apply. It also catches a peer list that repeats an id, which the next encode would refuse; no separate check is needed.
7. **Guard B (F2, F3).** One unit entry with base's digest for each `wsf:` unit of base that has a digest and that `next` holds under another key or not at all, compared by identity.
   - No entry for a file without a digest (it did not read at boot). `check` compares `written.get(identity)` with the entry's digest (`guard.ts`), so an entry without one matches every save that does not write that file. Nothing is lost: this page holds no text of it to write back.
   - No entry for a `ws:` record. `ScopedPlan.written` leaves out units that hold Refs (`codec/scoped.ts:961-965`, `:995-1000`), so it could never match. A comment where the entries are armed says both.
8. **After.** For each changed or removed workspace call the new seam `FastForwardHost.workspaces?.replaced(id, configBefore, configAfter | undefined)`. It is implemented in `workspaceModel.svelte.ts` with the existing private `enabledServerIds` (`:151-170`): invalidate, for that workspace, each server id enabled before and not after. `loadRealHost` loads it apart from the other modules, as it does the conversation seam (`index.ts:133-147`), so a failed load leaves the seam out and the page parks.
9. `prepareFastForward` receives the compare as an input, `run` passes the encoder's, and without one it uses the codec function with no memo.

### S5: the hook-rule form (`WorkspaceManager.svelte`, `WorkspaceHooks.svelte`)
Move `<WorkspaceHooks>` (`WorkspaceManager.svelte:1036`) into the `{#key selected.id}` block that already holds `WorkspaceScripts` (`:1038-1040`), and drop the effect that clears `form` and `notice`. A different workspace then still starts with a fresh form.

## Answers to S1 to S13 (conversations)
- **S1.** Two pages alone cannot reach "both hold it, base does not", because ids are random. Three pages can: B deletes X and commits; A and C both edited X and take B's tree, so each keeps its X with no base record (`conversationMerge.ts:370-374`); A commits, and C meets A's X. It is a saved conversation both changed, so the same row applies. Identical content converges.
- **S2.** `findSideChatIn` returns the last match in list order (`conv/sideChat.ts:19-33`). The copy sits directly before the original, so the original stays the current side chat and the copy is listed as an earlier one.
- **S3.** The copy keeps `importedFrom`, so it stays exempt from the count and keeps its character target. Deleting either one writes the bucket's removed marker (`conv/conversationStore.ts:681-700`); while the other is listed this changes nothing.
- **S4.** `TITLE_MAX` is applied only by `titleOf` (`conversationStore.ts:231-234`); no reader checks it. The copy title stays within it, so the suffix is always whole.
- **S5.** The writer drops a readable conversation past `maxPages` (`codec/conversations.ts:305-312`), so the merge checks first. `ENTRY_MAX_BYTES` needs no check: the copy names the same number of chunks. The copy can take the list over the count limit (default 200), but that limit is asked only when a new conversation is first saved, not at the next send in a saved one. The total-size limit (default 100 MiB) does apply to any send, and the copy adds bytes: at that limit the next send asks to delete the oldest or refuses with storage full (`utilityConversation.svelte.ts:1569-1601`). Nothing is deleted without a yes.
- **S6.**

| State | Key | What the copy does |
|---|---|---|
| Reminder cards | `reminderId` in the reminder list | Confirming in one shows confirmed in both |
| Suggestion cards | conversation, turn, item | Pending in both (R3) |
| Schedules | conversation id | Stay with the original |
| Scheduled import dedupe | turn ids inside one conversation | See R4 |
| Forget marks | conversation id and text hash | Copied (S3, MC-16347) |
| Memory notes, used memory | ids stored in turns | Carried |
| App-data grants | conversation id, in memory | The copy starts with none and asks again |
| Workspace, folder undo | workspace id | Shared by many conversations already |

- **S7.** Every pass encodes the front, conversations included (`codec/split.ts:1898`, `codec/scoped.ts:590`), so a kept mine differs from `next` and is written with no mark. Unnamed peer units are left to GC. Theirs and both arm base digests and mine's pre-take digests. Mine arms nothing: a chunk mine did not change has exactly the base digest and is a legitimate write.
- **S8.** `reloadOpenConversation` replaces record-derived state only; the typed draft is the screen's own state. Not covered today is the assistant binding (S2 step 3): without it every send after keep theirs over a bind made here is refused until the conversation is reopened. A stopped reply is no longer busy but can still settle a turn, hence S1 step 3d.
- **S9.** The merge reads no mode or `req`; `normalizeConversations` keeps every record and turn key (`codec/conversations.ts:73-105`).
- **S10.** Mine's fingerprint is `valueFingerprint({ record, turns })`; theirs is `valueFingerprint(keysOfEntry(entry))`. A change on either side while the dialog is open asks again.
- **S11.** Converge is step 3b, before the record is built. Placeholders are classified before the id loop (`conversationMerge.ts:251-273`).
- **S12.** Each id is its own row in the one `conflicts` list. A partly answered set asks only the rest (`saveLoop.ts:1361-1366`).
- **S13.** After theirs or both the peer sees no change to the original and gains the copy. After mine a peer with nothing unsaved takes it. A page that asks commits nothing, so two pages cannot ask each other at once.

## Answers to W1 to W8 (workspaces)
- **W1. "Only the peer changed".** The compare is the encoder's own.
  - Content not equal to base gets a fresh key, so the key list differs. `isSameUnit` answers false for a unit with no digest (`codec/reuse.ts:44-47`), so a missing digest reads as changed and parks. `flushDigests` runs before each attempt (`ff/index.ts:303`), so a missing digest is not the normal case.
  - It encodes the whole list and does not stop at the first difference. The existing reuse-only encoder (`codec/scoped.ts:1151-1168`) would stop there, but it hides base's units from `emitWorkspaces` and does not cover `putText` or `putParent`. A page with a damaged file would then always park. The gain would only be hashing time on a page that parks anyway.
  - Cost: `putText` skips framing and hashing for a remembered text whose digest equals base's (`reuse.ts:293-308`). The memo is sized for a full 100 MiB profile (`codec/chunkMemo.ts:11-15`). A warm page pays string compares. A page that has not saved since boot hashes the texts once, which its first save would do anyway. It runs only when the peer's key list differs.
- **W2. Damaged and unknown data.**
  - A file the boot could not read has no text. In the compare it is carried by base's unit (`split.ts:1325-1330`), so it does not count as changed. In the take it stays without text (S4 step 4), so it never becomes empty text, and the next save carries its unit again.
  - Unknown workspace and file fields come back through the boot's assembly. Record extras are kept in `objects.workspaces` and written back by `keepWorkspaceExtras` (`split.ts:1281-1287`).
  - A faulted live workspace makes `normalizeWorkspaces(db, false)` throw (`split.ts:1213-1219`), so the page parks.
  - A damaged, missing or newer peer unit parks in the read, as for conversations.
- **W3. A reply or an edit in progress.** Taken at once (MC-16349). No member is added to the wait set.
  - A run holds only the id (`utilityConversation.svelte.ts:2305`). Each workspace tool reads and writes the live list in one synchronous step (`mcp/workspaceclient.ts:197-300`, `ws/workspaceModel.svelte.ts:241`), so no call can straddle a take.
  - Across calls a model may read a file, then write it whole after the take. That can happen today between two replies on one page, because nothing in `utilityRuns.svelte.ts` ties a run to a workspace. `edit_file` needs an exact match of the current text, so only a whole-file write can replace the peer's text. MC-16349 accepts that.
  - If the reply already wrote something not yet saved, the lists differ and the page parks (MC-16345).
- **W4. A workspace the peer deleted.** The local delete is `workspaceModel.svelte.ts:206-221`.

| Step of the local delete | On a taken deletion |
|---|---|
| `invalidateServerClients` | Needed: run clients live in this page's memory (`mcp/runServerClients.ts:250-271`) |
| Tool grants, script approvals | Not needed: both are files in the shared store, and the deleting page removes them |
| Folder consent and undo | Not needed: desktop only, and the fast-forward runs only on Node pages (`ff/index.ts:243-245`) |

  Existing guards handle the missing id: every policy read answers `missing`, which refuses (`mcp/toolAuthorize.ts:695-714`), and tools and sends report that the workspace is gone.
- **W5. Security.** The taken value is what a reload would assemble, and the take writes no grant and no approval.
  - Deny rules and hooks are read per call (`toolAuthorize.ts:696`, `:758`; `utilityConversation.svelte.ts:1496`, `:2342`, `:2532`), so a rule the peer added holds from the next call.
  - A script needs a stored approval for its content hash, read right before the run, and the live entry is compared again after it (`mcp/scriptTool.ts:142-149`).
  - A server call needs a live offer for the exact definition in its URL and no invalidation in this run (`toolAuthorize.ts:405-412`). Turning a server off must also close its open client, which only `invalidateServerClients` does: hence S4 step 8. An unscoped invalidation would also drop sign-ins (`mcp/library/mcpOAuthStore.ts:365-369`), so the call must stay scoped to the workspace.
  - For a server that stays enabled with a new definition, nothing is invalidated, as in the local `acceptMcpChange`; the old URL is refused by the offer check.
- **W6. Open views.** No view holds a workspace object across an await and writes it back. `workspaceConfig.ts` mutators re-read the live entry (`liveTarget`, `:328`) and refuse a stale `expected`. Both imports plan again after their question (`src/lib/Utility/workspaceFiles.ts:98-113`, `ws/workspaceZip.ts:431-437`). Script drafts, the new-name field and the deny drafts are local state no list change clears.
  - One loss: the hook-rule form. Its effect reads the `workspaceId` prop, whose getter reads `selected`, a new object after any list change (`WorkspaceManager.svelte:95-96`). A reduced Svelte copy of the two components, run in scratch, reran the effect both on a list replacement and on an in-place edit with the same id. The real component was not tested. It already happens today when a reply on the same page writes a file; the take adds a way to reach it (MC-091), hence S5.
- **W7. Guard, oracle, advance.** S4 steps 3, 6 and 7. The advance must equal `previousOfTree` of the peer's whole tree. Writing the exact old text back within 5 minutes of a take asks once, as for every other taken record.
  - The guard covers the text of files that were readable at boot, and nothing else. A stale list that puts back an old record (config, deny rules, name, paths), a deleted workspace without files, or an old order is not caught.
  - That is accepted because of W6: no writer in the page keeps a list or a workspace object across an await and writes it back. `guard.ts` already states the same kind of gap for shard entries.
- **W8. Mixed cases.** The workspace block stays before the conversation merge, and all steps of a run apply together or not at all.

| Peer changed | This page changed | Result |
|---|---|---|
| Workspace and conversation X | X | The row for X; the workspace is taken with Apply, whatever the choice |
| X | Workspace and X | The row for X; the next commit writes this page's workspaces |
| Workspace | X only | Workspace taken, X saved, no question |
| Workspace | Workspace | Park (MC-16345), even if X also differs |

## Expected files
- Code: `ff/conversationMerge.ts`, `ff/prepare.ts`, `ff/chatCopy.ts`, `ff/records.ts`, `ff/conversationHost.ts`, `ff/index.ts`, `ff/read.ts`, `ff/advancePrevious.ts`, `codec/split.ts`, `codec/assemble.ts`, `codec/index.ts` if exports need it, `store2/saveEncoder.ts`, `store2/deferredPrevious.ts`, `store2/ui/peerUi.ts`, `src/ts/process/utility/utilityConversation.svelte.ts`, `src/ts/process/utility/assistants/memoryStore.ts`, `ws/workspaceModel.svelte.ts`, `src/lib/Utility/WorkspaceManager.svelte`, `src/lib/Utility/WorkspaceHooks.svelte`, `src/lang/en.ts` and `cn`, `de`, `es`, `ja`, `ko`, `vi`, `zh-Hant`.
- Tests: `T/conversationFastForward.test.ts`, `T/conversationFastForwardLoop.test.ts`, `T/ffConflictMulti.test.ts`, `T/ffConflictKeepBoth.test.ts`, `T/conversationHost.test.ts`, `T/peerUi.test.ts`, `T/workspaceFastForward.test.ts`, `T/workspaceMemo.test.ts`, `T/ffRead.test.ts`, `T/deferredPrevious.test.ts`, `T/ffFixtures.ts` (`AttemptOptions` gains `collect`, `answers`, `newId`; `testHost` gains a workspace seam), `assistants/tests/memoryStore.svelte.test.ts`, `ws/tests/workspaceModel.svelte.test.ts`, `src/lib/Utility/tests/WorkspaceHooks.svelte.test.ts`.
- Not touched: `store2/commit.ts`, `store2/saveLoop.ts`, `PeerConflicts.svelte`, `server/node/server.cjs`.

## Invariants and compatibility
- I1. Before Apply the database is unchanged and nothing is committed, a waiting workspace change included.
- I2. After Apply only a version the person dropped is gone.
- I3. No stored shape changes. A copy is an ordinary page entry, record and chunks; the added marks are ordinary v1 entries; the workspace take writes no unit at all. Releases 0.1.4 (`5c72b686f`) and 0.1.3 (`e69ebe03e`) both hold the conversation and workspace readers for these shapes.
- I4. Older tabs beside a new one: 0.1.4 takes the new build's conversation commits when it changed nothing itself, else parks. 0.1.3 parks on any peer conversation change. Both park on any workspace change. All as today.
- I5. Utility data is fork-only (MC-774) and `.bin` is untouched. Android data is read in place (MC-350); the fast-forward does not run there.
- I6. Dirty dependencies are unchanged: each list is one `Reflect.set`, hooks run after the encoder moves.
- I7. The schedule runner's page has no `resolve`, so it never asks. It now takes workspace changes instead of parking.
- I8. This page's workspace list is replaced only when it encodes to exactly base's units.
- I9. A take never gives this page a tool, server or script right that a reload would not give.

## Acceptance scenarios
- A1. Both pages change A: one row, preselected keep both; database and store are unchanged until Apply.
- A2. Mine: A is this page's version on both pages.
- A3. Theirs: A is the other tab's version and the open view shows it.
- A4. Both: A is the other tab's version and stays open; "<title> (Copy)" holds this page's version, every key kept; both pages end with the same list.
- A5. The row appears whichever units the peer changed.
- A6. Several conversations and a chat row settle with one Apply.
- A7. A change on either side while the dialog is open asks again.
- A8. A running or stopping reply delays the question, also for a conversation both pages added.
- A9. A stale writer after theirs or both parks; keep mine never trips the guard.
- A10. Racing imports still converge without a row.
- A11. The row names the character of a side chat or an imported Iris chat.
- A12. A message forgotten in the original stays forgotten in the copy.
- A13. A copy that would not fit parks and nothing is asked.
- A14. A workspace change only the peer made appears here with no message and no commit, and later saves go through, also when the changed file was damaged at boot here.
- A15. Workspaces both pages changed park and nothing here changes.
- A16. The mixed cases of W8.
- A17. A running reply loses a server the peer turned off, obeys a deny rule the peer added, and keeps working otherwise. The change does not wait for the reply (MC-16349).
- A18. An open hook-rule form keeps its text when workspaces change.

## Required tests
Pre-fix base `66924a127`. Every regression row is DESIGNED, NOT DEMONSTRATED. "Parks" means `prepareFastForward` returns `park` with reason `conversations` (C rows, although `collect` is true) or `workspaces` (W rows). A row whose new field does not exist on the base must fail on that result, not on a missing export. "Guard" means compatibility guard, passes before and after. "New path" means a guard of code that does not exist on the base, so there is no pre-fix claim. Fixtures use the real encoder (`seedChain`, `commit`, `nextTree`) and the lean peer source (`changedOnly`), per MC-329.

### Conversations
| Id | Scenario | Class | Pre-fix failure | File and fixture |
|---|---|---|---|---|
| C-R1 | A1: `collect`, both edit A. One record: id, label, choices, preselect, `keepBoth`; list byte-equal, no events. An answer given before a further edit of A here, or before a further peer commit to A, asks again | regression | parks | `conversationFastForward`, G1 world |
| C-R2 | A2: answer mine. Same object, no event, no guard entry for A, the plan over `next` writes A, and `createGuardB` armed with the result does not hit | regression | parks | same, 3-chunk world: mine edits the record only, the peer an old turn |
| C-R3 | A3: answer theirs. List equals the peer's, `taken:A`, plan unchanged, oracle passes | regression | parks | same |
| C-R4 | A4: answer both. Original equals the peer's; the copy directly before it equals mine except id and title; unknown record and turn keys, `req` and an unknown mode kept; only `taken:A` | regression | parks | same, record with extras |
| C-R5 | A5: the peer edits only turns while mine edits only the record, and the reverse: `need` names the withheld units, then the row | regression | parks (`CodecAssembleError`) | same; read back the lean source to prove the unit is withheld |
| C-R6 | A8, both changed: `unwinding` holds A: a wait on A and no record; the row once cleared | regression | parks | same |
| C-R7 | S1: both pages hold C with no base record, different content: the row; each answer applies | regression | parks | G6 world with `collect` |
| C-R8 | S2: a side chat both changed, answer both: `findSideChatIn` returns the original | regression | parks | same |
| C-R9 | A6: A, B and a config field both changed: three rows in one result; answering only A asks B and the field again | regression | parks | same |
| C-R10 | Copy titles: `X (Copy)` held gives `(Copy 2)`; 80 code points stay 80 with a whole suffix; empty gives `(Copy)`; two copies of equal titles differ | regression | parks | same |
| C-R11 | A13: `maxPages` one short of the copy parks before asking; one more page asks | new path | n/a | same, `conversationParams` |
| C-R12 | A9: after theirs and after both, mine's pre-take object put back hits Guard B on `uc:A`; a later append to the original does not | regression | parks, so no guard exists | same as N1-R1 |
| C-R13 | S13: two simulated pages with `step`, each choice: both end idle and equal, bounded commit count | regression | the second page parks | D-R5 harness with answers |
| C-R14 | A8, F1: both pages hold C with no base record, different content. Once with C busy, once with C unwinding: a wait on C, no record, no step, no guard entry; the row once cleared. Busy with identical content: waits, then converges | regression | parks | G6 world with `collect` |
| C-L1 | A1 to A4 in the real loop with A open: held dialog, no commit while held; after Apply the store holds the result; the view stays on A | regression | the loop parks with today's prompt, `resolve` never called | `conversationFastForwardLoop`, `resolver` held |
| C-L2 | A7: a third page commits a change to A while the dialog is open: asked again with a new theirs fingerprint | regression | `resolve` never called | `ffConflictMulti`, P13 shape |
| C-L3 | MC-16343: the peer page, booted at its own tree, hears each result: `applied`, no prompt, equal lists | regression | no result to hear | `ffConflictMulti`, `handOver` |
| C-L4 | The own commit loses its race after keep both, and after keep mine, to a peer commit that does not touch A: nothing asked again, the copy or mine is saved | regression | parks before any commit | `ffConflictMulti`, RET8 shape |
| C-L5 | S8: A open and unchanged here, the peer binds an assistant: the view's `assistantId` follows | regression | taken, but `assistantId` stays null | `conversationFastForwardLoop` |
| C-U1 | The conversation note; a chat row keeps `peerKeepBothCopy`; an empty title and a bidi character | new path | n/a | `peerUi.test.ts` |
| C-U2 | A11: every line of the row table, from a real record and slot list through the merge's label to the shown text | new path | n/a | `conversationFastForward` for the label, `peerUi.test.ts` for the text |
| C-M1 | A12: the copy id has every readable `suppressed` and `chatLeftOut` entry of the original, unknown keys and `assistantId` kept; other conversations' entries unchanged; an inert container untouched; at 1,000 entries and at 256 KiB the marks are still added | new path | n/a | `memoryStore.svelte.test.ts` |
| C-M2 | The real host maps `copied`; the marks and the copy are in one commit; the same after the peer also changed `utilityMemory` | new path | n/a | `conversationHost`, `conversationFastForwardLoop` |
| C-G1 | No `collect`: G1, G6, B-G1, B-G2, B-G3, B-G6, B-G7, C-G1, C-G3 still park | guard | n/a | existing |
| C-G2 | B-R1 to B-R4 converge with `collect` on and give no record | guard | n/a | existing rows, run with `collect` |
| C-G3 | A duplicate or damaged placeholder next to a both-changed A keeps its reference and place after each choice | regression | parks | `dupWorld`, `heldWorld` |
| C-G4 | `copyNameFor` chat results unchanged | guard | n/a | `ffConflictKeepBoth`, existing |
| C-G5 | F1: states that do not wait today still do not. Busy: a conversation only this page holds, while the peer changes A (kept, A taken); one both pages deleted. Unwinding only: unchanged here and changed by the peer (taken); unchanged here and removed (dropped); changed here and removed (kept); added by the peer with no tombstone (taken); identical content (converges, B-R1 world); both changed without `collect` (parks) | guard | n/a | `conversationFastForward` |

Existing row that flips by design: G12 (both pages imported identical conversations) converges instead of parking.

### Workspaces
| Id | Scenario | Class | Pre-fix failure | File and fixture |
|---|---|---|---|---|
| W-R1 | The advance equals `previousOfTree` of the peer's whole tree for: a text edit, rename, file add, file delete, workspace add, delete, reorder, delete of all, config change, record extras changed; then for a chain of random edits | regression | throws `CodecAssembleError` | `workspaceFastForward`, `nextTree` and `changedOnly` |
| W-R2 | `readPeerTree` fetches the changed record and changed file and no unchanged one; a missing or damaged changed file and a newer record each park | regression | the read is `ok` without those units | `ffRead`, counting backend |
| W-R3 | A14: each edit of W-R1 through prepare and apply: the list equals `assembleDatabase` of the peer's tree, unchanged workspaces are the same objects, the plan over `next` is unchanged, the oracle passes | regression | parks | `workspaceFastForward`, `prepareAfterPeer` |
| W-R4 | A15: the peer edits w1 while this page has a changed text, a rename, a new workspace, another order or another config: parks, list untouched | guard | n/a | same |
| W-R5 | A base file unit without a digest and an unchanged list: parks | guard | n/a | same, digest removed from the old encoding |
| W-R6 | W2: w1 has a file the boot flagged; the peer edits another file of w1, then renames the flagged one: taken, the flagged file has no `text` key, and the next save names its old unit | regression | parks | `bootWorkspaceFileFlagged` world |
| W-R7 | W2: unknown workspace, file and record fields are there after the take and in the record this page writes after its own later edit | regression | parks | records written with extras |
| W-R8 | W7: the entries are exactly the `wsf:` identities of the files that were edited or deleted. The pre-take list put back hits Guard B, for a text edit and for the deletion of a workspace that has files; a different new edit does not | regression | parks, so no guard exists | `createGuardB` over the result |
| W-R9 | A peer tree whose list repeats a workspace id: parks as `oracle`, the list is the one before | new path | n/a | hand-built tree; no real page can write one |
| W-R10 | The host without the workspace seam parks | guard | n/a | `testHost` without it |
| W-R11 | A17: `replaced` for a removed workspace, a server turned off, one turned on, one with a new definition: only ids enabled before and not after are invalidated, scoped to that workspace | new path | n/a | `workspaceModel.svelte.test.ts` |
| W-R12 | A17 through the loop: a run opened a client in w1, the peer turns the server off and adds a deny rule: after the take the client is closed, `serverChangedInRun` is true and the policy view holds the rule | regression | parks | `conversationFastForwardLoop` |
| W-R13 | W3: a live run in w1, the peer edits another file of w1: applied without a wait; a later `commitWorkspaceChange` by the run lands on the peer's list and the commit holds both | regression | parks | same |
| W-R14 | A14 in the real loop: `applied`, no prompt, no commit, the encoder holds the peer's units | regression | parks | `workspaceFastForward`, `mergeWorld` |
| W-R15 | A16: peer changed w1 and A, this page changed A: the row; before Apply neither is changed; each choice applies with the workspace taken | regression | parks as `workspaces` | `conversationFastForwardLoop`, `resolver` held |
| W-R16 | A16 and MC-16343: this page wrote a file and changed A, the peer changed A; keep both; the peer page hears the commit: `applied`, no prompt, equal lists and workspaces | regression | this page parks | `ffConflictMulti`, `handOver` |
| W-R17 | W1 cost: after one save, a take of a one-file change hashes only that file's text | new path | n/a | `workspaceMemo`, `digestSpy` |
| W-R18 | `workspacesMatch` changes neither the acknowledged encoding nor the pending key, answers false for a faulted workspace, and the deferred encoder forwards it | new path | n/a | `workspaceMemo`, `deferredPrevious` |
| W-R19 | F2: w1 has a file the boot flagged. Once the peer deletes that file, once it rewrites it (its text then appears here). Both are taken, and a later save that changes only `username` does not hit the guard | regression | parks | `bootWorkspaceFileFlagged` world, `createGuardB` over the result and the next plan |
| W-U1 | A18: type a rule name, then write a file in the same workspace: the form and its text stay; choosing another workspace starts without a form | regression | the form is gone | `WorkspaceHooks.svelte.test.ts`, mounted through the manager |

Rows of `workspaceFastForward.test.ts` that flip by design: "a peer change to a file's text is refused", "an added workspace, a removed workspace and a removal of every workspace are each refused", "the prepare parks a peer change to a workspace file", "the run parks a peer change to a workspace". W-R1, W-R3 and W-R14 replace them. The rows about a peer change elsewhere, a store with no workspace and kept extras stay unchanged as guards.

Pre-change baseline, run on `66924a127` for r2 and again by Gate 1: `workspaceFastForward`, `conversationFastForward`, `conversationFastForwardLoop`, `workspaceMemo`, `ffConflictMulti` and `WorkspaceHooks.svelte`, 6 files, 156 tests, all passed.

Scratch runs for r3 on `66924a127`, real encoder and test host. They support the design and replace no row above.

| Run | Result |
|---|---|
| Every state of C-G5 on the unchanged source | Each behaves as the row says, so C-G5 is a true guard |
| Both added, busy or unwinding, no `collect`, unchanged source | Parks |
| A scratch copy of the merge with the one check of step 2, over C-G5 | Same results; only the busy both-added state changes, to a wait |
| The same copy over `conversationFastForward*` and `ffConflict*` | 7 files, 133 tests, all passed |
| Two wrong copies: the check before the two early exits; `unwinding` counted for every case | Both pass the same 133 tests and fail C-G5's states, so no existing test guards this move |
| Guard entries for a flagged file the peer deletes, and one it rewrites | Without the digest rule an unrelated save hits; with it, no hit. A readable file still hits when the old list is put back |

### Live check rows
Two pages P and Q on one scratch Node server on this PC, synthetic data, mock model. Reuse the #2710 setup (`Agents/Findings-2026-12-24-store2-conversation-live.md`), including its OS stub that makes Utility reachable. Rows with a file use `mock-openai.mjs --tool-call <the workspace write tool> --tool-args <json>`. Watch the server's commit key.

| Row | Do | See |
|---|---|---|
| LV1 | Q has X open and streams a reply; P adds a turn to X during it | No question while streaming; then the dialog on Q: "Conversation: X", keep both selected; no commit from Q |
| LV2 | Press Apply | Q still shows X with P's version; History on both pages lists "X (Copy)" with Q's reply; P shows no message; Q can send in X at once |
| LV3 | Repeat, keep mine, with X open on P | P's open view changes to Q's version, no message |
| LV4 | Repeat, keep theirs, with text typed in Q's composer | Q shows P's version; the typed text is still there |
| LV5 | Two conversations, one of them a side chat, and one character chat changed on both pages; "Same choice for all" keep both, Apply | One dialog with three rows, one reading "Side chat with <name>: <title>"; three copies; both pages equal after reload |
| LV6 | After LV5 wait 20 s | No further commit from either page |
| LV7 | Q idle with the workspace open and a hook rule half typed; on P a Hybrid reply writes a file in it | Q lists the new file with no message and no commit; the typed rule is still there |
| LV8 | Both change Hybrid conversation X; P's reply also wrote a file. On Q keep both, Apply | The row appears, no reload prompt; Q has P's file and the copy |
| LV9 | The same with Q's reply writing the file | P, idle, takes the conversation, the copy and the file with no message |
| LV10 | Replies on both pages each write a file before either hears the other | The page that saves second shows today's reload prompt (MC-16345) |

## Mutants to kill
| Mutant | Must fail |
|---|---|
| M1 both-changed still parks with `collect` | C-R1 |
| M2 the preselection is applied without an answer | C-R1, C-L1 |
| M3 mine arms the base digests | C-R2 |
| M4 mine is dropped to theirs | C-R2 |
| M5 theirs or both arms no pre-take digests | C-R12 |
| M6 both makes no copy | C-R4 |
| M7 the copy holds the peer's version | C-R4 |
| M8 the copy keeps the original's id | C-R4 |
| M9 the copy is built from known keys only | C-R4 |
| M10 the copy is placed after the original | C-R8 |
| M11 a missing unit parks instead of `need` | C-R5 |
| M12 no unwinding check in step 3 | C-R6, C-R14 |
| M13 both-added still parks | C-R7 |
| M14 only the first conflicting conversation is returned | C-R9 |
| M15 titles in use not updated between copies; suffix cut | C-R10 |
| M16 no page-limit check | C-R11 |
| M17 the fingerprint of theirs is constant; of mine is constant | C-R1, C-L2 |
| M18 `sameContent` skipped when `collect` is on | C-G2 |
| M19 the view's assistant is not re-derived | C-L5 |
| M20 the `taken` hook also runs for the copy | C-R4 (events) |
| M21 the conversation row uses the chat note | C-U1 |
| M22 one of the two mark lists is not copied; a cap check stops the copy | C-M1 |
| M23 a side chat shows the plain label; a removed group reads as a removed character | C-U2 |
| M24 the take ignores `workspacesMatch(db, old)` | W-R4 |
| M25 the compare ignores order; it treats a unit without a digest as equal | W-R4 (order), W-R5 |
| M26 a file without text gets an empty text | W-R6 |
| M27 the advance keeps base's extras for a changed record; it drops them for an unchanged one | W-R1 |
| M28 the advance keeps a removed workspace's units | W-R1 |
| M29 the read skips changed files; it fetches every file | W-R2 |
| M30 unchanged workspaces are rebuilt instead of kept | W-R3 |
| M31 the list follows this page's order, not the peer's | W-R3 |
| M32 no guard entries for files; none for a deleted workspace | W-R8 |
| M33 no workspace oracle | W-R9 |
| M34 a missing seam is ignored | W-R10 |
| M35 `replaced` is not called; it invalidates without the workspace scope; it invalidates servers that stay on | W-R12, W-R11, W-R11 |
| M36 the compare runs without the memo | W-R17 |
| M37 the workspace step is applied while the row is still unanswered | W-R15 |
| M38 the hook form's clearing effect is kept | W-U1 |
| M39 the both-added case skips the wait decision | C-R14 (busy) |
| M40 the wait decision runs before the two early exits | C-G5 (only here, both deleted) |
| M41 `unwinding` counts in the wait decision for every case; it is checked before the converge | C-G5 |
| M42 a file without a digest gets a guard entry | W-R19 |

## Risks and trade-offs
- R1. Until Apply this page's version is only in its memory; closing the tab loses it. Same as every other row.
- R2. Keep mine drops the other tab's version with no restore point. That is the choice as worded; keep both is preselected.
- R3. Known limitation: a suggestion card still pending in both versions stays pending in both, so a new-character card can make a character from each. Each needs its own tap.
- R4. A scheduled reply imported here can be part of "this tab's version". While the dialog is open the original still holds the imported pair, so a retry of the import finds it and writes nothing (`conv/conversationStore.ts:443-446`). After Apply:
  - within the 120 s save wait, the commit counts as covering the import and its record is used up. After keep theirs the scheduled reply is gone, with the version the person dropped;
  - after that wait timed out, the record is held and a later pass imports the reply into the peer's version again. After keep theirs it comes back; after keep both it is in both.
- R5. After keep both the same text exists twice, so memory recall can return a passage from each. Forgotten messages stay out of both.
- R6. Older-build tabs keep today's parks (I4).
- R7. Workspace files are not part of the row. Whatever is chosen, files either reply wrote stay in the workspace, so after keep theirs a file can remain with no reply here that mentions it.
- R8. If a reply on this page changes a workspace while the dialog is open and the peer changed one too, the next pass parks instead of applying the answers.
- R9. A page that has not saved since boot hashes its workspace texts once at the first take. With 100 MiB of text that is a noticeable pause; it was not measured.
- R10. A reply here that read a file before the other tab's change and then writes the whole file replaces the other tab's text without a question. Accepted by MC-16349.
- R11. Known limitation: the guard does not see workspace records (W7). A future writer that keeps a workspace list across an await would need its own check.

## Finding dispositions
### Gate 1, round 1
| Finding | Disposition |
|---|---|
| F1 both-added has no busy check | ADDRESSED: S1 steps 2 and 3, C-R14, C-G5, M39 to M41 |
| F2 a flagged file arms an entry without a digest | ADDRESSED: S4 step 7, W-R19, M42 |
| F3 `ws:` entries never fire | ADDRESSED: the entries are dropped; S4 step 7, W7, W-R8, R11 |
| Simpler path for F1: one busy and unwinding decision before the split | ADDRESSED in part. Busy moves as suggested, after two early exits. `unwinding` does not move for a conversation this page holds: that would delay four states that settle at once today: taken, dropped, kept, converged (C-G5) |
| Simpler path for F2 and F3: arm only `wsf:` units with a digest | ADDRESSED as suggested |
| OQ3 reads as open | ADDRESSED: closed with MC-16349 |
| Step 2b runs before the `!collect` park | Left as it is (now 3a and 3c). The park must follow the converge, which needs the units; an extra condition would only save a read on a page that parks |
| `workspacesMatch` could stop early | Not taken up, reason in W1 |

### Grilling of r1 (unchanged from r2; F1 and F2 here are the grilling's own numbers)
| Finding | Disposition |
|---|---|
| Q1 Hybrid reply that wrote workspace files | ADDRESSED: MC-16344, MC-16345; slice S4, W-R rows, LV7 to LV10. Its note about files left after keep theirs is R7 |
| Q2 rows named by title only | ADDRESSED: MC-16346; S1 steps 10 and 11, S2 table, C-U2 |
| OQ1 forget marks | ADDRESSED: MC-16347; S3, without a cap check |
| OQ2 store page limit | ADDRESSED: MC-16348; S1 step 7, C-R11 |
| F1 R4 wording | ADDRESSED: R4 rewritten |
| F2 S5 sentence | ADDRESSED: S5 rewritten |
| R1, R2, R5, R6 need no question | ADDRESSED: kept as risks |
| R3 a known-limitation line is enough | ADDRESSED: marked so |
| R4 needs only F1 | ADDRESSED with F1 |
| No test or live row used a workspace | ADDRESSED: W-R12 to W-R16, LV7 to LV10 |
| Not checked by the grilling: I3 and I4 | Partly reopened (P6). The S6 card rows, R3's card mechanics and S10's cost were read for r1 only and not again here |

## Premises
For r3 I read P1, P3, P4, P8, P9 and P12 to P15 in the source myself. P2, P5, P6 and P10 carry r2's reading, which Gate 1 checked (P6 in part, as stated there).

- P1 REOPENED: the merge parks at `conversationMerge.ts:350-357` and `:381-383`; the page parks at `prepare.ts:1149-1151`.
- P2 REOPENED: the read leaves out a unit base holds under the same identity (`ff/read.ts:162-171`), and `offered` covers only units mine did not change, so such a row parks today. By reading; C-R5 demonstrates it.
- P3 REOPENED: a `need` is read and decided again with the same `collect` and `answers`, at most twice (`ff/index.ts:301-338`).
- P4 REOPENED: waits are handled before a conflict (`ff/index.ts:339-367`).
- P5 REOPENED: an answer is applied by the next pass, after which the same attempt plans and commits (`saveLoop.ts:1349-1376`, `:2147-2200`).
- P6 REOPENED for the workspace reader: `assembleWorkspaces` exists in both release revisions, and both park on a workspace difference. For conversations it is INHERITED from r1. Neither release was run against data of this change.
- P7 INHERITED FROM SIZING: a kept mine is written by the next commit, as `mineOnly` is. C-R2 and C-L1 check it.
- P8 REOPENED: today a workspace change parks at `prepare.ts:1133-1137` and throws at `advancePrevious.ts:136-138`, and the read fetches no workspace unit (`ff/read.ts:239-262`; `wantedOf` lists none). The sizing left the last point open.
- P9 REOPENED: the advance runs before the prepare in each attempt (`ff/index.ts:304-305`), so changed records must already be in the source. That is why S4 loads them in the read.
- P10 REOPENED: a taken `utilityMemory` field and the mark copy do not collide: hooks run after all steps, on the live value (`ff/index.ts:422-428`). C-M2 checks it.
- P11 INHERITED from r1: the S6 rows on reminders, cards and app-data grants.
- P12 REOPENED: the three busy checks and their conditions (`conversationMerge.ts:328`, `:366`, `:384`), and the two cases that reach none of them. Checked by the scratch runs above.
- P13 REOPENED: `unwinding` stays true from Stop until the run's `end()` (`utilityRuns.svelte.ts:145-153`), and the deferral ends once neither `busy` nor `unwinding` holds (`ff/index.ts:205`). So a wait from step 2 or 3d ends by itself.
- P14 REOPENED: a flagged workspace file is registered with no digest (`previousOfTree.ts:142-166`), and `check` matches an entry without one (`guard.ts`). Checked by a scratch run.
- P15 REOPENED: `written` holds no unit that names other units (`codec/scoped.ts:995-1000`).

## Open items
- No open product question.
- For the Orchestrator:
  - S2 step 3 and S5 fix gaps that exist today without this ticket's row. Both are included because the new flows reach them (MC-091); C-L5 and W-U1 prove each alone.
  - The follow-up issue for workspaces both pages changed must be filed with the PR (MC-16345).

Artifacts: this file; throwaway scratch in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/convconflict/r3-scratch/` (probes, configs, three scratch copies of the merge, run logs, the script that edited r2 into this file). Nothing in the repository was changed.

# Orchestrator amendment A1, 2026-12-25 (after Gate 1 r2 [APPROVE], base now `268b07e4d`)

Source of the change: #2917 merged after Gate 1. `conversationTitle` (`conv/conversationTitle.ts`) now shows an imported Iris history as "Iris history: <name>" from its marker and ignores the stored title. A copy made by keep both keeps `importedFrom`, so it would look the same as the original in History, against MC-16342.

- A1.1 `conversationTitle` appends the stored title's copy suffix, `(Copy)` or `(Copy N)`, to the name it works out for an import ("Iris history: Alice (Copy)", "Iris history of a removed character (Copy)"). The marker rule is shared with `conversationCopyTitle`. A stored title without the suffix, and every conversation that is not an import, is shown as today.
- A1.2 The conflict row of an import keeps MC-16346: "Side chat with {character}: {stored title}". It uses the stored title, so the character is named once.
- Tests: C-T1 in `conv/tests/conversationTitle.test.ts` (new path): an import with a `(Copy)` and a `(Copy 2)` title for a character, a group, a blank name and a removed holder; without a suffix unchanged; an ordinary title ending in `(Copy)` unchanged. C-U2 also checks A1.2. Mutant M43: the suffix is not appended, fails C-T1.

Gate 1 r2 improvements 1 to 4 are taken into the implementation checklist:
- G1 The page-limit measure counts each row's original with the larger of the two chunk counts.
- G2 The rule "no busy period may await a commit" names `unwinding` too, in `prepare.ts`, `conversationHost.ts` and at `conversationBusyHere`.
- G3 The workspace read treats a record as unchanged when its key is among base's workspace record keys; the advance and the prepare use the same lookup.
- G4 The header comments of `advancePrevious.ts` and `conversationMerge.ts` are corrected with the code.
