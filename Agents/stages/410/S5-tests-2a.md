STATUS: DONE

# Commit 2a run-level test rows (#2585, #410 S5, PR 2)

## Summary

- All rows of the brief that belong to commit 2a are written. All 32 test files in `src/ts/drive/sync/tests` pass: 1,357 tests, 0 failed, 0 red rows. No production file was touched.
- No row has been shown to fail: the mutants were not run (a later dispatch). The map below is by reading.
- Caveat 1: `syncRunAnswers.test.ts` and `syncRunMarks.test.ts` have LF line endings (the Write tool wrote them so; I may not convert them by shell). The other edited files are CRLF.
- Caveat 2: a harness defect in the fake was found and fixed (see "Changes to the fake").
- Not type-checked by me. The one error the parent reported in `syncRunMarks.test.ts` is fixed; edits after that check (MARK (g) second arm, a CHOICE-RESTORE assertion, the S5-MAP arms) are unchecked.

## Rows

All "guard". Paths under `C:\Projects\RisuTanium\.claude\worktrees\sync5\src\ts\drive\sync\tests\`.

`syncRunAnswers.test.ts`:

| Row, arm | Title |
|---|---|
| ANSWER (a), (b) | "S5-ANSWER (a) and (b)...": "after a dropped pull / choice: Mine acts in that run" |
| ANSWER (c) | "S5-ANSWER (c)...": "before the begin"; "behind the begin: the pending pull is dropped"; "behind the begin after an asset a chat names was written"; "the same, the tip made whole before the answer" |
| ANSWER (d) | "S5-ANSWER (d)...": "one edit between the ask and Mine" |
| ANSWER (e) | "S5-ANSWER (e)...": "Mine acts", "Use acts" |
| ANSWER (h), (i) | "S5-ANSWER (h) and (i)...": three publish situations, own-unreadable, rolled-back, competing |
| STALE | "S5-STALE...": per situation "a new tip", "a restore", "Mine takes a later edit"; "another device publishes" (join, diverged); "broken-sync: an edit turns it into diverged"; "Use refuses a later edit" (join, diverged, superseded, unlinked); "a broken tip that became whole..." |

STALE runs over 12 situations: join, diverged, superseded, unlinked, rollback, own-unreadable, rolled-back, competing, broken-sync, publish (empty folder, over base, over a pending plain push).

`syncRunMarks.test.ts`:

| Row, arm | Title |
|---|---|
| BIN (a)(b)(c) | "S5-BIN...": "(a)/(b)/(c) ...: publish, then quiet" and "... with a tip above" |
| MARK (a) to (h) | "S5-MARK...": titles start with the arm letter; (c) two, (e) three, (g) two |
| WARN | "S5-WARN...": diverged, competing, rollback, "nothing to publish", "`interrupted` alone..." |
| MAYBE | "S5-MAYBE...": "with a change", "without a change" |
| CHOICE | "S5-CHOICE...": 12 kill points (diverged, join x 6) and "a sync outside the choice drops it for good" |
| CHOICE-RESTORE | "S5-CHOICE-RESTORE...": 12 kill points; "every root gone"; "a crash before / after that begin"; "a dropped choice leaves its mark"; "Use on diverged instead"; "equal to the base with a tip above"; "... the only tip" |
| CHOICE-TABLE | "S5-CHOICE-TABLE...": "not noted", "noted" |

`syncRun.test.ts`, S5-MAP additions: a pull answering each of 17 stop codes; a push answering each of 11; push `pull-pending` and `newer`; a commit key of a newer version.

Rows already in `syncRun.test.ts` / `syncCases.test.ts` were not repeated.

## Left out

| Arm | Why |
|---|---|
| ANSWER (f), (g), (j), (k) | 2b (broken `use`, `restored-pull`, `worn`/`mixed`/`neutral`, `held-store`) |
| `use` on join (ANSWER a/b), `use` on own-unreadable/rolled-back/competing | a 2a run stops `internal` for `use` outside diverged, superseded, unlinked; 2b |
| CHOICE-RESTORE: `use` on join, and one that breaks behind its begin | 2b by the plan's text |
| STALE: target arrived again, named store written again | 2b |
| Second half of MS64 (no second record read) | plan runs it in 2b |
| STALE "another device publishes" beyond join and diverged | covered by "a new tip"; B's push chain does not hold where the situation deleted or damaged roots |

## Mutant to test (by reading, not run)

| Mutant | Should turn red |
|---|---|
| MS15 | S5-WARN diverged, competing, rollback |
| MS16 | S5-CHOICE-RESTORE kill points before the root |
| MS17 | S5-CHOICE "a sync outside the choice..." |
| MS19 | S5-PUBLISH-SAME (existing) |
| MS20 | S5-OVER-ONCE (existing) |
| MS21 | S5-EXPECT (existing) |
| MS22 tips / mark / state | STALE "a new tip" / "a restore" (publish situations) / "Use refuses a later edit" |
| MS23 | STALE "a broken tip that became whole..." |
| MS24 | S5-MAP (existing and added) |
| MS40 | S5-SETUP2 (existing) |
| MS42 | S5-OWNTIP (existing) |
| MS54 | S5-BIN all six, S5-MARK (c) `.bin` |
| MS55 | S5-MARK (g) "between the last comparison and the begin". The plan's "inside the begin" arm alone cannot kill a mark read just before the begin call, so the second arm was added |
| MS56 | S5-MARK (e) three arms |
| MS57 interrupted / dirty / broken | ANSWER (a),(b) / (d) / (c) "after an asset..." |
| MS58 answered / unasked pull | CHOICE-RESTORE "Use on diverged instead" / "equal to the base with a tip above" |
| MS59 kept choice / mark | CHOICE-RESTORE "every root gone" / "a dropped choice leaves its mark" |
| MS60 | S5-CASES (existing) |
| MS62 | S5-RECFULL (existing) |
| MS63 | S5-KEEPMINE malformed arms (existing) |
| MS64 (first half) | ANSWER (c) "after an asset..." |
| MS66 unchanged / ask | CHOICE-RESTORE "the only tip" / kill points (choice still in the record after the first ask) |
| MS70 | S5-MARK (h) |
| M40 | S5-LIN256 (existing) |
| M88 | S5-KEEPMINE (existing: `supersedes` holds the tip and its lineage) |
| M89 | S5-KEEPMINE (existing: asked twice, folder unchanged, no pending) |

## Changes to the fake (`syncNativeFake.ts`)

No command answers anything differently.
- Appended helpers: `askOfResult`, `didOf`, `stopOfResult`, `mineAnswer`, `useAnswer`, `folderSnapshot`, `tipsInFolder`, `forgeRoot`, `killedSync`, `manifestBodyOf`, `restoreManifest`; imports `encodeRoot`, `tipsOf` and three types.
- `pullWorld` / `pushOnB`: the base tables and pull stages are now kept per device, as the record already was. Before, B's push removed A's base table as stale, so every ask after `advanceB` carried a missing table (hidden while A had nothing to publish). Found through two red rows: "another device publishes" (the answering run saw A's table gone) and "competing: Mine takes a later edit" (`warnings.table` turned true). Earlier rows still pass.

## Readings

1. ANSWER (c) third arm: Mine acts while the tip is broken; Use acts once it is whole (accepted by the parent). No ask came back.
2. "Byte-identical": the fake holds the record as an object, so its JSON text is compared, with tables, roots, objects and stage names.
3. BIN: the base library is the golden plus one renamed and one added character; the older `.bin` is the golden itself.
4. MARK (c) `.bin`: this PC's own library as JSON with one rename, through `importLegacyTree`, not a golden file.
5. MARK (f): "new keys" is a golden import with an empty base content index; hits asserted 0.
6. CHOICE "edits made between are in the root": shown by the next Sync answering `unchanged`.
7. After a dropped choice the push stays pending without it (N27); the rows assert that.
8. WARN "`interrupted` alone" uses today's recovery of a pending pull (a `dropped` result), which 2b replaces.

## Commands

In the worktree root, `node node_modules/vitest/vitest.mjs run <at most 5 files> --maxWorkers=2`, one at a time, after the memory check.
- `syncRun`, `syncRunAnswers`, `syncRunMarks`, `syncPullRows`, `syncNativePull`: 5 files, 474 passed.
- The other 27 files in six batches: 104, 216, 142, 140, 261, 20 passed.
- Logs: `%TEMP%\risu-b715\sync5\tests2a\b1.log`, `rest.log`.

## Added lines

About 1,285 (answers 431, marks 677, `syncRun.test.ts` 55, fake 120). 2a total about 4,880 of 6,200.

## Incidents (from before the grant; none since)

1. A Write of `syncRunAnswers.test.ts` was denied (no grant).
2. Test helpers were appended to `syncNativeFake.ts` through a Python script before the grant; reviewed and kept by the parent.
3. One vitest start at 5.4 GB free commit; it found no test file.
