# Sizing: #2699 conflict row for a conversation both pages changed

Base `origin/main` `66924a127`. Tier 2, critical contract: persisted read and write with two writers (fast-forward take/keep over the acknowledged encoding, Guard B, dirty dependencies). Rulings: MC-16340 to MC-16343 (product rulings, `Agents/mc/convconflict.md`).

Labels: READ = read in source by the orchestrator in this session; TO CHECK = the designer must open it.

## Trigger
`mergeConversations` returns PARK when both pages changed one conversation and `sameContent` is false. `prepare.ts` turns any merge park into `parked('conversations')`, so the page stops saving everything and offers a reload that loses this tab's version.

## Mechanism (READ)
- The conflict dialog exists: `ConflictRecord`, `ConflictAnswers`, `answerFor`, `valueFingerprint` (`fastForward/records.ts`); `settle()` in `prepare.ts` (answered, asked, or parked when `collect` is false); `Prepared` kind `conflict` with `waits`; `saveLoop.ts` `askConflicts`; `ui/peerUi.ts` `conflictLabelText`, `rowOf`; `src/lib/Others/PeerConflicts.svelte`. An answer applies only while both fingerprints match, over the newest peer tree, under the write lock.
- Chat keep both: `makeChatCopy` / `copyNameFor` (`chatCopy.ts`), fresh id from `ctx.newId()`, copies at the top of the list.
- `mergeConversations` takes neither `collect` nor `answers`. It already assembles the peer's copy of a both-changed conversation, using this page's matching units, but only for `sameContent`; a missing unit there is a `CodecAssembleError` park, while a taken conversation's missing unit is a `need`.
- "Mine stays over the peer's tree" has a precedent: `mineOnly` (peer deleted, mine changed). The next commit writes it again.
- `conversationsStep.after` calls `dropped`, `restored`, `taken` on the host; `taken` reloads the open view.
- `run` in `fastForward/index.ts` handles `waits` before `conflict`.

## Smallest coherent change
1. `conversationMerge.ts`: a both-changed conversation yields a conflict record, or applies its answer: mine = keep this page's object in the peer's order; theirs = take; both = take plus a copy of mine with a fresh id and title.
2. `prepare.ts`: pass the settle rule and id source in, collect the records, keep one dialog for all rows.
3. `records.ts` / `peerUi.ts`: a label kind for a conversation, and the keep-both note (`peerKeepBothCopy` says "a copy of the chat"; decide whether it can be reused as it is).
4. `en.ts` plus 7 locales by the translator role.
No storage format change, migration or `server.cjs` change is expected. Do not touch `src/ts/storage/store2/commit.ts` (#2585 is editing it).

## Points the plan must settle from source (TO CHECK)
- S1 `base === null` with both an entry and mine (both pages added one id): parks today. Can it happen in practice (scheduled runs, boot imports)? If so, does the same row fit?
- S2 A copy of a side chat (`sideChatOf`): `findSideChatIn` returns the LAST match in list order, so the copy's position decides which one opens. MC-16342 needs the original to stay current.
- S3 A copy of an Iris import (`importedFrom`): what deleting the copy writes to the removed-import markers, and whether the count exemption should carry over.
- S4 `TITLE_MAX` is 80 code points: a "(Copy)" suffix on a long title. Empty titles.
- S5 `pagesFit` / `maxPages`: the save drops a readable conversation past the last page. A copy must never cause that loss. Same for `ENTRY_MAX_BYTES`.
- S6 State keyed by conversation id or turn id: Iris and reminder card outcomes, schedules bound to a conversation, scheduled import dedupe, memory sources, app-data grants, workspaces and undo, read-aloud. For each: does a copy with the same turn ids act twice or lose its tie? Pending cards in the copy matter most.
- S7 `keep mine`: which marks or dirty flags make the commit write it, and proof that the peer's units are not left half-referenced. Guard B entries for each choice: a stale writer must be caught after theirs/both, and keep mine must not trip Guard B on its own legitimate write.
- S8 View state on theirs/both: `reloadOpenConversation` with a typed draft, a queued message, an edit or a pending question; busy and unwinding ids must still wait.
- S9 Read-only conversations (unknown mode, `req`) and unknown record keys: a copy must carry every key unchanged.
- S10 Fingerprints: what they cover, and cost for a large conversation.
- S11 `sameContent` must still converge without asking (MC-15121), and placeholders must still be carried by reference (MC-15261).
- S12 Several both-changed conversations at once, together with chat rows; "same choice for all".
- S13 The other page after each choice: it must fast-forward without a new conflict (MC-16343), and two pages answering at the same time must converge, not loop.

## Live check
Two pages on one scratch Node server on this PC with synthetic data (needs a build: one heavy slot).

# Amendment 1 (after plan r1 and the grilling, `grill-r1.md`)

New rulings: MC-16344 (take a workspace change only the peer made; product ruling), MC-16345 (both changed still parks; scope cut), MC-16346 (side-chat row names its character), MC-16347 (copy the forget marks), MC-16348 (a copy that does not fit parks). OQ1 and OQ2 are closed. Corrections F1 (R4) and F2 (S5) of the grilling stand.

## Workspaces: mechanism (READ)
- `prepare.ts` parks on any difference of `manifest.fixed.workspaces` before the conversation merge runs. `advancePrevious` throws on the same difference and otherwise carries the old `ws:` / `wsf:` units and `objects.workspaces` extras.
- `readPeerTree` fetches the units `wantedOf` lists; whether that includes workspace records and their files is TO CHECK. Files are children named by the record.
- A record (type 28) holds the workspace's own fields, config included, and one entry per file; a file (type 29) is only its text. The encoder keeps record extras (`keepWorkspaceExtras`) and carries a file without `text` (damaged at boot) by its earlier unit or its own `ref`.
- `emitWorkspaces` can hold a faulted workspace whole from the previous encoding.
- Limits: 1 MiB per file, 25 MiB and 500 files per workspace, 100 MiB in all.

## Points the plan must settle for workspaces (TO CHECK)
- W1 "Only the peer changed": compare this page's live list with the acknowledged encoding by digest, cheaply for up to 100 MiB (is there a memo to use?). A missing digest must never read as unchanged.
- W2 Placeholders, faulted workspaces and unknown record or file fields survive a take; a boot-flagged file in either copy never becomes empty text.
- W3 A run on this page that uses the workspace, or an edit open on it, when the take lands: wait, or take? `commitWorkspaceChange` re-reads the live list per call, but a tool may read and write in two steps.
- W4 A workspace the peer deleted: the local delete also calls `invalidateServerClients`, `removeWorkspaceToolGrants`, `removeWorkspaceScriptApprovals` and removes folder consent and undo. Which of these does the page need on a taken deletion, and which are shared or per page?
- W5 Security: the peer's `config` can enable servers, hooks and scripts. A take must not grant this page more than a reload would (approvals by hash, live clients, hook state).
- W6 Views that hold a workspace object or a draft (WorkspaceManager, WorkspaceMemory, WorkspaceServers, WorkspaceHooks, WorkspaceScripts, the picker). Unsaved typed text must not be lost or later write an old value back.
- W7 Guard B and the oracle for the take; `advancePrevious` must match `previousOfTree` of the peer's tree.
- W8 Mixed cases: peer changed workspaces while this page changed the conversation (the row must appear), and the reverse.
