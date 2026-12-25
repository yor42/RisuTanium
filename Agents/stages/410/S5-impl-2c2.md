# #2585 commit 2c, remediation of Gate 2 round 1

Status: implemented. 41 sync test files pass (1,714 tests); limited type check shows no error under `src/ts/drive/sync`. No commit.

## Changes
- `src/ts/drive/sync/syncDiff.ts`
  - F1: `ownCharacters` leaves out hidden system characters through `isHiddenSystemCharacter`; `holdsNothing` and `countsOf` use it. The list (`diffsOf`) still names them.
  - F2: a character's signature is the whole shard entry except `ENTRY_NOT_COMPARED` (`u`, `chaId`, `chatPage`, `lastInteraction`, `al`, `il`, `chats`) plus the chat signatures.
  - Improvement 1: `diffOf` and `chatsOf` are synchronous and record core oids; `named` reads the cores of all characters of all listed syncs, per side, `PULL_OID_BATCH` at a time (`chatNames`). Folder cores go through the new uncached `readFolder`; the cached `folderFrames` serves the trees only. Caps unchanged.
  - Improvement 3: a throw in `holdsNothing` counts as empty.
- `src/ts/drive/sync/syncRun.ts`: the comment of `secondConfirm` ("without a character of the user's"). No code change.
- `tests/syncDiff.test.ts`: 8 new tests; the unreadable-store row has the arm where the sync has the store, and its title says both.
- `tests/syncEmpty.test.ts`: 5 new tests.
- `tests/syncNativeFake.ts`: not changed by this remediation.

## Red before the fix
Rows written first, run on the unfixed code: 11 failed, 36 passed, each failure an assertion.

| Fix | Red rows | Failure |
|---|---|---|
| F1 | join with only `§playground`; recovery question (`restored-pull`); counts without it | ran to `done` where an ask was expected; counts included it |
| F2 | trashed here, trashed there, out of the trash here, out of the trash there, changed `firstMsgIndex`, unknown entry field | list empty |
| Improvement 1 | 100 characters on each side | 108 `readObjects` requests (limit in the row: 30) |
| Improvement 3 | throwing store read in `holdsNothing` | promise rejected |

Green before and after (guards): damaged roots only; `chatPage` and `lastInteraction` alone; the unreadable-store row; "one character without chats is not empty".

## Scratch mutants
Temporary edits of the two sources, `syncDiff.test.ts` and `syncEmpty.test.ts`; both sources restored and hash-checked. Every mutant was red.

| Mutant | Failed tests |
|---|---|
| `view.kept.length === 0` to `asked.tips.length === 0` (improvement 2) | 1 (damaged roots only) |
| hidden characters not left out | 3 |
| `trashTime` not compared | 4 |
| `firstMsgIndex` not compared | 1 |
| `chatPage` and `lastInteraction` compared | 1 |
| this PC's names read one core per request | 1 (143 `readUnits` calls, limit 60) |
| the folder's names read one core per request | 1 (108 `readObjects`, limit 30) |

## Verification
- `tsc -p %TEMP%/risu-b715/sync5/tsc/tsconfig.json` through `lightrun.mjs`: exit 2, five errors, all outside `src/ts/drive/sync` (`hostBridge.ts` 3, `chatML.ts` 1, `v3.svelte.ts` 1).
- `bash %TEMP%/risu-b715/sync5/alltests.sh`: exit 0, 41 files, 1,714 tests passed.
- CRLF: LF count equals CRLF count in the four edited source and test files.
- Not run: `pnpm check`, build, cargo, the full suite.

## Readings and limits
- `dsp`, `name`, `image`, `tags`, `creator`, `creatorNotes` and `characters` are compared: only `al` and `il` were taken as the derived lists. A build that derives `dsp` differently would list a difference that is none (the safe direction).
- Name failures: a chat core that does not parse now leaves only that chat unnamed. A read request that fails leaves up to one batch (512 cores) unnamed, where before it was the chats of one character.
- "No chat core frame is kept" holds by construction (`chatNames` over `readFolder`); no row asserts it.
- Not addressed, outside this brief: F3 items 1 to 4 (records the orchestrator is editing) and the repeated-`chaId` limitation. F3 item 5 is now true through improvement 3; item 6 is done.
- For the records: reading 4 of `S5-impl-2c1.md` and the 2c text of the plan need the F1 and F2 amendment.
