STATUS: implemented; all 41 sync test files pass; type check not run locally (CI)

# #2585 commit 2c: list, second confirm, sandbox

## Summary
- The list (`diffOf`), the second confirm (`empty-publish`) and `sandbox.sync()` are in. No commit, no mutants (a later dispatch), no UI or copy.
- **Type check: not run**, on the brief's amendment. Types were checked by reading only. Type errors found by CI come back.
- The sandbox entry has no test of its behaviour (only the existing static-import guard); its `recover()` change is read-verified.

## Changed files (worktree-relative)
- New: `src/ts/drive/sync/syncDiff.ts` (350 lines).
- `src/ts/drive/sync/syncAsk.ts`: `SyncDiff` is now `unlisted` or a list (`characters`, `total`, `other`), with `ChatDiff`, `CharacterDiff`, `DiffChange`. `SyncAsk.diff` keeps the shape of C3.
- `src/ts/drive/sync/syncRun.ts`: `listed` (fills `diff` on a returned ask) and `secondConfirm`, both used by `question` and `recoveryQuestion`; header comment.
- `src/ts/drive/sync/devSyncSandbox.ts`: `sync(password, answer?)`; `recover()` reads the record and view first (C7).
- `syncCases.ts` is unchanged: `emptyPublishAsk` from 2a already does what is needed.
- Tests: new `syncDiff.test.ts` (9 rows) and `syncEmpty.test.ts` (9 rows); `syncCases.test.ts` (S5-SHOWN also checks that the second question carries the followed ask's fingerprint, tips, target, own and stores); `syncRun.test.ts` (`not-bound` from `slotsList`, `marker-not-ok` from `sessionOpen`); `syncNativeFake.ts` (`shardEntriesOf`, `editShards`: character and chat edits as real store2 commits).

## Readings (to be judged at Gate 2)
1. **C4 key.** The `empty-publish` ask carries the followed ask's fingerprint unchanged (C1). That key already holds its case, and pull id, phase and stores where the case has them. `target` and `own` are carried as members of the ask, not added to `key`: the answering run forms the followed ask, whose key never holds them (plan 2a, "Shown only"). If C4 means `target` and `own` must be in the key, that changes `keyOf` for `restored-pull` and `neutral` and needs a ruling.
2. **When the second confirm is skipped.** `view.kept` is empty (nothing in the folder, T1). A folder with damaged roots only is not T1, so it asks, with `counts: []`.
3. **A local tree that cannot be judged** counts as empty (one more question). Not reachable with a build that succeeded.
4. **Character equality** is name, core, lore, scripts and the chats (core, chunks, alt). Chat order, `chatPage`, `lastInteraction` and the like do not count; asset and inlay lists show as `assets` / `inlays`.
5. **A chat's name** comes from this PC's copy when it has the chat, else from the folder's. So a chat renamed only by the other PC is listed under this PC's name.
6. **`other`** is two-way (this PC against the tip), also when a base is readable.
7. **A base whose root or tree cannot be read** gives a two-way list; an unreadable tip or local tree gives `{ unlisted: true }`. Any error inside the list is swallowed into that, so a fault there never blocks a question.
8. `diff` is made for the syncs in `options.use`, plus the target of `restored-pull` and `neutral`; none for `mixed` and `worn`; `null` when that set is empty. The `empty-publish` ask has `diff: null`.
9. S5-SHOWN already built `empty-publish` over `join`, `restored-pull` and `neutral` in the pure test; it is extended by the check above and by the run-level arms of S5-EMPTY.

## Verification
- `bash .../sync5/alltests.sh` (background, through the queue), exit 0: 41 files, 1,685 tests passed, no failure.
- `vitest run syncDiff.test.ts syncEmpty.test.ts` after the last test edits, exit 0: 2 files, 18 passed. The last edits to `syncDiff.test.ts` and `syncNativeFake.ts` were made while the full run was going, so this run is the one that covers their final form.
- CRLF kept on every touched and new source file (line count equals CRLF count).
- `pnpm check`: not run.
- Mutants: not run. MS41's rows are in `syncEmpty.test.ts` (skip arm: "join" and the C1 arm; asked-for-empty-folder arm: "an empty folder has nothing to count").

## Size
About 850 added lines (production about 440, tests about 410), against the estimate of 1,300 and the stop at 1,950.

## Open items
- None blocking. Reading 1 is the one to look at first.
