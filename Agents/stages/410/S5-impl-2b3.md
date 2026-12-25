# S5 commit 2b, part 3 (C16, C17, remaining rows)

Status: DONE, with ONE row left red as the plan states it (see "Red row"). Everything is uncommitted. No mutant was run. No `pnpm check`, build or cargo run.

## Red row (production does not do what the plan says; not A or B)
- Row: `syncRun2b.test.ts`, S5-MAP2 "a repair of the sync to put on top of that fails leaves the superseding root pending and ends the run".
- Failure: result is `{ kind: 'stopped' }`; expected `{ kind: 'done', did: { superseding: 'pending' } }`.
- Location: `src/ts/drive/sync/syncRun.ts`, `Run.tables` -> `stillOwed` -> `repairOwnTip`, with no handling of the sync error, so it ends as an ordinary stop. The pending push and the competitor are left as the plan wants (those assertions pass).
- Plan sentence (2b status table): "`repairOwnTip` before S | sync error | `superseding: 'pending'`, the run ends".
- `S5-impl-2b1.md` deviation 3 already says "a repair failure is an ordinary stop". Arbitration needed: amend production or the plan.

## A. C16 (MC-16270), keep for its own commit
- `src/ts/storage/store2/commit.ts`, `checkTree` only (+5/-3): reads `new Set(descents.map(key))`, checks every entry as before, returns `missing` deduped, one comment sentence on the invariant.
- New tests: `src/ts/storage/store2/tests/restoreSharedKeys.test.ts` and `src/ts/drive/sync/tests/syncRestoreAfterPull.test.ts` (kept in separate files).
- Red before: 11 of 12 failed with RangeError "appears twice in one step" (the 12th is the sanity row that the manifest really shares keys). Green after: 12/12. Logs: `...\sync5\impl2b3\red-a.log`, `green-a.log`.
- `storeImport.ts`, by reading only (file unchanged): the two undeduped reads (`withStoredFileRefs` over `fixed.workspaces`, `withStoredConversationRefs` over `fixed.utilityConversations`) read the base manifest's records. The encoder refuses repeated workspace ids and repeated readable conversation ids, so their records/pages are not expected to share a key with this build's writers. Edge not proven: held (placeholder) conversations' ids are not in that uniqueness set; a repeat there would make `readUnits` throw a RangeError, which those reads do not catch.
- The type error you reported in `restoreSharedKeys.test.ts` is fixed with the `UnitBody` domain type (no cast). Please rerun the type check: all test edits after your run are unchecked by `tsc`.

## B. C17
- `syncRun.ts` `recoveryQuestion`: `mine` over `pull.phase !== 'pending'` needs `commitIsDurable()`; else stop `unconfirmed`, nothing written.
- Rows (`syncRun2b.test.ts`, S5-KEEPMINE durable): restored-pull from committing, restored-pull from landed, neutral, mixed, worn, each with answer false and throws, plus "a pull that never committed needs no durable commit".
- Red before: the 8 restored-pull/mixed/worn rows got `done` (log before the fix; neutral already had the check). Green after.

## C. Rows and arms (under `src/ts/drive/sync/tests/`)
| Row | Where |
|---|---|
| S5-RL1..RL4, RESTORE, FINISH, GONE-USE, GONE-LOSER, GONE-CLASS, MIXED, NEUTRAL | syncUnfinished (existing) |
| S5-R-S4B | syncUnfinished (new) |
| S5-THEIRS2, S-FAIL, S-REPAIR, S-TABLE, BASE-LOSER | syncSupersede (existing, THEIRS2 extended) |
| S5-JOIN2 | syncSupersede (new) |
| S5-MARK2 (a), (b) x2, (c) x2 | syncRunMarks (new) |
| S5-BROKEN-LIST, ASK-LIST, W2, RESTART, MAP2 (unfinished pull) | syncRun2b (new file) |
| S5-HELD-* | syncHeld (existing) |
| S5-MAP2 (held statuses) | syncHeld: stageObjects missing/damaged, body read missing/damaged/io; write-back flush `absent` in HELD-RETRY |
| S5-VALID | syncCases (existing, not repeated) |
| S5-ANSWER (f) | syncRun2b; (g) syncUnfinished S5-FINISH and S5-GONE-USE; (i) use: syncRunAnswers (new: rolled-back, competing); (j) worn syncRun2b, mixed/neutral syncUnfinished; (k) syncHeld |
| S5-CHOICE-RESTORE 2b (`use` on join; broken behind begin) | syncRunMarks (new) |
| S5-EXPECT 2b | syncHeld S5-HELD-PULL "a held store written between the classification and the pull..." (existing) |
| S5-STALE 2b | syncHeld S5-HELD-ANSWER (store written again); syncRun2b (target arrived again) |

## D. Mutant map (mutant -> row expected red; by reading, none run)
- MS24 (2b half): S5-MAP2 in syncRun2b and syncHeld (added: commit key `too-new`, landedPhase flush `absent`, stageObjects, body read, write-back `absent`). The repair row is already red, so it cannot judge the `repairOwnTip` arm.
- MS25, MS26: S5-RESTORE; MS26 also S5-RL1. MS27: RL3.
- MS28: THEIRS2 omitted-ref rows. MS29, MS65: S-FAIL. MS30: BASE-LOSER. MS31: S-TABLE. MS32, MS33: S5-W2.
- MS34: S5-MIXED (root deleted arm; the later chat edit stays). Caveat: rewriting an item already at the target value is not observable.
- MS35, MS36: HELD-ROOT, HELD-PEER, HELD-RETRY. MS37: HELD-PULL. MS38: HELD-RETRY. MS39: HELD-RETRY, HELD-ANSWER. MS43: HELD-ROOT, HELD-MOOT. MS44: HELD-ASK (a). MS45: HELD-ASK (b). MS46: HELD-ANSWER. MS47: HELD-GONE. MS48: HELD-ANSWER (fingerprint.held), HELD-PULL (expect.held). MS49: HELD-PULL "not resumed over a held store written since".
- MS50: GONE-USE. MS51: GONE-LOSER. MS52: GONE-CLASS.
- MS61: MARK2 (a); (b) both rows. MS64 second half: ANSWER (f). MS67: S-REPAIR. MS71: ANSWER (j). MS73: BROKEN-LIST. MS75 (FINISH half): FINISH (i), (ii), (v). MS77: ASK-LIST. MS78: FINISH (vi). MS79: THEIRS2 "a tip outside the choice", S-REPAIR. MS80: FINISH (iii).
- M21: THEIRS2 landing-run row. M56: THEIRS2 "competition settled elsewhere" plus a new order assertion (pushBegin after pullAdvance). M57: THEIRS2 cut rows. M58: THEIRS2 "tip outside the choice". M93: S5-MIXED Cancel. M94: new THEIRS2 "an edit saved after the base advanced is not part of S". M99: omitted-ref rows, now also cut at `after:pushPublishRoot`.
- X2 (S5-mutants-2a.md, C13): FINISH (vi), "the record stands" (compares the whole record).

## Changes to older tests
- syncRunMarks: the (c) `.bin` row now calls the new helper `restoreFromBin` (same steps).
- syncHeld: the vectors write-back row's setup moved into `keptVectors` (shared with the `absent` row); assertions unchanged.
- syncSupersede: order assertion added; the omitted-ref row runs at two cut points.
- `ownInlayRoot` moved from syncRun2b into `syncNativeFake.ts`. No fake command answer changed.
- syncHeld had lost its CRLF to a scripted edit of mine; restored and re-verified.

## Readings and deviations
- MARK2 (a) "killed after the landing": cut `after:pullAdvance` (a restore over a still-landed pull asks `restored-pull`, not S).
- MARK2 (c), no-restore arm: as written it looks unreachable. Without a restore, no ask over a landed pull offers a begin (`mixed` finishes from the stage, `worn` offers only Keep mine). The row does: landed, finished without a question, then a `use` that breaks behind its begin -> `restored` null. The restore arm replaces the landed pending literally (target gone).
- R-S4B "later stamp": the restore is made after one edit. For a record without a mark, a restore that is the very next write after an ordinary pull commit sits at `baseSeq+2` and reads as the pull's own (the bulk window in `restoredAfterLanding`). Follows from the plan's window; flag it if that limit is not accepted.

## Lines added (2b total against HEAD)
- Production 1,118; tests 3,036; total about 4,150 of the 5,660 limit (this dispatch about 960).
- C16, not counted: production 5, tests 260.

## Verification
- `node node_modules/vitest/vitest.mjs run <up to 5 files> --maxWorkers=2`, 12 batches over all 38 sync test files, restoreSharedKeys, 14 store2 files, stage4Reproducers, nodeLiveServer, storeRestore, restorePointCard, operationEndShells and the two presetKeep restore-point files (script and log: `...\sync5\impl2b3\final.sh`, `final.log`).
  - 9 batches passed outright.
  - syncRun batch: 276/277, the red row above.
  - syncSupersede/syncUnfinished batch: the R-S4B "later stamp" row failed (my fixture, see reading); after the fix syncUnfinished + syncSupersede 109/109.
  - nodeLiveServer: the three "earlier server builds" cases fail with `Cannot find module 'node-html-parser'` (dependency not resolvable here; unrelated to these files). The other 4 files of that batch passed.
- syncHeld after the line-ending repair: 54/54.
- `git diff --check`: clean (only the existing LF/CRLF notices on the Agents docs). Every changed `src` file is CRLF throughout.

## Pre-existing edits
Parts 1 and 2 are preserved. No commit, stage, stash, reset or branch change. Scratch only under `...\sync5\impl2b3`.
