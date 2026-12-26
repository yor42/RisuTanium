# Stage handoff: #2983, PR #3028, 2026-12-26

- **State:** finished. PR #3028 closes the issue. There is no next stage.
- **Commits:** 3f7b8d581 (app, tests, wiki, server readme), 65484038d (records), 4eea5c533 (merge of main). Gate 2 read 4eea5c533. After that only these records were added.
- **Reviews:** Gate 1 `[EDITORIAL]` (`gate1-r1.md`), Gate 2 `[APPROVE]` (`gate2-r1.md`).

## Decisions
MC-16830 in `Agents/mc/undoroom.md`: an undone change and its Undo count as one change. It takes the place of the scope cut MC-16633. MC-16831 to MC-16839 were not used.
- The rule is `roomTaken` in `folderUndoPlan.ts`, used by `selectCaps`. The removal order, protection, marks, age trim, commit order and saved format are unchanged.
- All copies together stay within twice the byte limit.
- `listFolderUndo` and `listGrantFolderUndo` have no number limit.

The accepted plan is `plan-r1.md`; `addendum.md` wins over it.

## Changed files
- App: `folderUndoPlan.ts`, `folderUndo.ts`
- Tests in `src/ts/process/mcp/folder/tests/`: new `folderUndoRoom.test.ts` and `folderUndoRoomModel.test.ts`; changed `folderUndoChain`, `folderUndoEngine`, `folderUndoGrant`, `folderUndoPlan`, `folderUndoShared`
- Documents: `docs/wiki/Hybrid-Folder-Tools.md` (Undo, Limits), `server/node/readme.md` (Undo history)

## Test results
- CI on 4eea5c533: type check, build, all six unit test shards and the server smoke test passed.
- Gate 2 on the code before this PR: 26 tests fail, 326 pass. On the commit: 365 of 365 pass in the changed test files and the Node Undo list test.

## Left open
- Nothing was run on a device.
- Dropped: two more selector test rows that Gate 2 offered. The reviewer ran both against the shipped code with the right result, and a mistake there would cost about one old change.
- Known limitations are listed in the PR text.
