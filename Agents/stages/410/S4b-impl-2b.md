STATUS: DONE with one amendment request (A1, stage lengths) and omissions listed below

# S4b-2 part b hand-back (sync4b-coder2b)

## Summary
Recovery r1-r4 with the G-s counter and the Keep mine offer, the landed-page `restart` in the push, the fake's power-loss
extensions (settle, removed-entry revival, event log, recording vector store, `recover`, `unitEdit`, `healAt`) and the rows
for them. 215 tests in the six brief files pass; `src/ts/drive/sync` 28 files / 871 tests pass; `pnpm check` 0 errors.
All 41 mutants are killed. Worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, nothing staged or committed.

## Files and line counts (final)
- NEW src/ts/drive/sync/pullRecovery.ts, 246 lines (LF; git normalizes, untracked).
- MOD pullCommit.ts (CRLF kept) 880 -> 899: `landedPhase<D>` generic over the done value, `LandedContext<D>`, `readStagedObject`,
  `markLandedPageForTests`.
- MOD syncPull.ts (LF kept): `PullStop.offer?: 'keep-mine'`, `PullDoneUnlisted` (MC-15735).
- MOD syncPush.ts (CRLF kept): `'restart'` stop code, `pageHoldsLandedPull()` checked before `withBusy` and `flush`, import of pullCommit.
- NEW tests/pullRecovery.test.ts, 464 lines, 31 tests. NEW tests/pullDurability.test.ts, 216 lines, 12 tests.
- MOD tests/syncNativeFake.ts (CRLF kept, +about 130 lines this part): `FolderModel` `settle`, `revived`, `pruneEmpty`, `events`,
  ghosts for unsynced removals; `FakeSyncNative.healAt`; `PullWorld.recover`, `PullWorld.vectors`, `PullWorldSpec.localVectors`
  (a recording vector byte store inside the file model, injected as `backends.vectors`), store `delete`/`deleteMany` mirrored
  into the file model, `unitEdit`, `commitManifest` (peerCommit refactored onto it).
- MOD tests/syncPush.test.ts (+23): S4b-LANDEDPAGE push arm. tests/syncPushRows.test.ts (+26): S4b-PUSHGATE for committing,
  landed, side begun.
- Size: S4b-2 as a whole now about 3,640 lines (tracked 530 insertions plus new files 3,110), under the 5,600 stop line.

## Verification (run from the worktree root)
- `node node_modules/vitest/vitest.mjs run <the six brief files>`: 6 files, 215 passed, 0 failed.
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 28 files, 871 passed.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): COMPLETED 12996 FILES 0 ERRORS 9 WARNINGS (the existing svelte fixture and
  tsconfig-overwrite warnings).

## Red evidence
Part b's production code (recovery, push restart) was written before its rows, so there is no captured red run of the
rows against a pre-state. The pre-state for recovery is "the module is absent" (feature-absent red, class G), and for the push
arm the pre-state is the mutant `MB38`. The evidence is the mutant table; every row below fails against its mutant in a scratch
mirror (C:\Users\yor42\AppData\Local\Temp\sync4b\scratch2b\m, runner scratch2b\mutants.ps1, results scratch2b\results.txt; the
worktree was never touched by a mutant). Red evidence that did occur: the first run of the rows found 6 failures of my own
fixtures (a local inlay reference made the additive write change the local digest; raw backend errors are not PortableError)
and 4 in the durability rows (removed-entry ghosts, missing vector store, landed-page flag left over between two worlds).

## Mutant table (tests failing; all six brief files run together)
| mutant | failed |
|---|---|
| MB57 W1 skipped | 15 |
| MB85 W1 after N16 | 10 |
| MB87 N16 after a W1 not-flushed answer | 2 |
| MB86 N21 after a W2 not-flushed answer | 3 |
| MB81 W1 ignores flushOwed | 3 |
| MB58 r4 W2 over the items it wrote only | 2 |
| MB90 planted second writer of each replacing asset | 2 |
| MB42 in-run failure counted | 5 |
| MB62 stage-missing failure not counted | 1 |
| W2 flush failure not counted | 1 |
| MB76 (vector tree left out of the set) | 2 |
| MB79/MB84 (inlay body key left out; one mutant covers both halves, pre and post) | 2 |
| MB38 push not refused in a landed page | 1 |
| MAP push restart -> busy | 1 |
| MB52 r2 resumes without pull_drop | 5 |
| MB69 r2 local != pre resumes | 1 |
| r2 targetValid ignored | 1 |
| MB60 r2 resumes in a landed page | 2 |
| MB56 r3 N18 without commitDurable | 1 |
| MB68 r3 "== pre" mapped landed | 2 |
| MB43 neutral ask writes landed | 1 |
| MB65 r3 PortableError taken as neither | 1 |
| MB64 b8 PortableError advances anyway | 1 |
| MB54 hash-named judged done by oid | 1 |
| side exemption applied to every side (the plan's D mutant M76) | 1 |
| side exemption removed | 1 |
| MB40 mixed ask not honoured | 3 |
| MB70a done treated as not done | 4 |
| MB70b to-write treated as mixed | 10 |
| MB74 r4 result drops omittedUnits | 1 |
| MB78 unreadable list stops the finish | 2 |
| unreadable list reported as empty | 2 |
| MB41 offer at one failure | 4 |
| MB41b offer never | 4 |
| offer not carried on the stop | 4 |
| MAP none -> dropped; restart -> dropped; dropped -> none | 1, 2, 2 |
| MAP neutral ask -> mixed; mixed ask -> neutral | 1, 1 |
| MAP r3 unconfirmed -> refused | 1 |
No survivors, no equivalents argued. (MB81 is killed by the stale-read variant "passes false"; the "read before the drop" variant
is not separately mutated.)

## Answers to the brief
- r1: none (also over a push pending). r2: resume through `pull_drop` and a fresh `pullPrepare` + b1-b9 (B4, B7, B8), or drop
  with `interrupted: true`; r2.0 `restart` in a landed page. r3: durable commit -> N18 then r4; manifest == pre -> N17 then
  r2 (or `restart`); neither -> neutral ask; `commitDurable(undefined)` false -> `unconfirmed`, nothing written; PortableError
  -> its code. r4: per-item judgement, mixed ask writes nothing, hash-named always written (F2), `sideStarted` side exempt, W2
  over the whole `pending.replacing`, G-s offer when any entry has `failed >= 2` after the run (also for post-commit `io`
  and a W2 `flush` failure, MC-15731/15732), `omittedUnits` read from the staged list, unreadable -> `omittedUnits: null`,
  `omittedUnreadable: true`, finish anyway (MC-15735).
- Landed-page rule: recovery takes no hold and no flush (rows assert `flush` is never called and only `finish` is logged);
  r3/r4 are allowed in a landed page, r2's resume is not.
- Rows done: S4-INTERRUPT a, b, f, f2, g, h, c, d, e, j, k, k2; S4-SIDEEDIT; S4b-GS (in-run not counted, first no offer, second
  offers, failing side not last, stage missing, W2 flush, success after failure); S4b-FLUSHORDER (join, replacing plus inlay,
  vector create/remove, vector tree absent before, r4 after a kill before W2); S4b-WRITESET (clean pull covered, planted writer
  seen, key prefixes); S4b-FLUSHOWED (K35, equal items not flushed without a drop, owed read after a second drop); S4b-FLUSHFAIL
  in recovery; S4b-PORTABLEMAP at r3 and at b8 in recovery; S4b-LANDEDPAGE push arm and recovery arms; S4b-PUSHGATE.

## Production changes to part a, with reasons
1. `landedPhase` generic over the done value and `LandedContext<D>`: recovery's result may be the "unlisted" finish.
2. `readStagedObject` exported from pullCommit.ts: recovery reads the staged left-out list through the same stage reader.
3. `markLandedPageForTests`: test hook beside `clearLandedPageForTests`.
4. syncPull.ts `PullStop.offer`, `PullDoneUnlisted`. `PullDone` kept as it was so the part a tests still type-check.
5. Commit deps stay optional (`commitDepsOf` still gates), so the S4a rows stay green; part c may make them required.

## Amendment request A1 (stage lengths in recovery)
Failure: a stage read needs the object's plaintext length (`stageRead(..., plainLen)`; Rust answers `damaged` for a chunk
past the last, the same status as a truncated stage file), and the length exists only in the in-run prepare (`locate`).
Recovery has no prepared pull. Causal link: without a length, r4 cannot tell the end of an object from damage, so it would
write a truncated asset silently or never finish. What I did: recovery asks the session's `locate` for the lengths of the
objects it will read (the items to write and the omitted list). `locate` answers from the session's index, no folder bytes
are read, but an object whose pack the index no longer lists is `io` (failed item, counted by G-s). Smallest coherent
correction if the maintainer wants no `locate` after step 3: let `stage_read` chunk 0 (or N8) carry the object's total
plaintext length in its reply (Rust, S4b-1 surface), or record each replacing item's length in N16/`pull_add_replacing`.
Until then part c and the gates should treat "recovery uses `locate` for lengths" as a deviation from "no folder read after
step 3".

## Observations (behavior, not defects)
- r2's `local state == pre.state` test is false after the additive phase when this PC's own manifest references an item the
  pull then adds (a dangling local inlay reference): such a pull is dropped with "interrupted" instead of resumed. Safe direction.
  Rows use `targetInlay: null` for the resume arms for that reason.
- A failure that is no stop (a raw store error, a crash) in recovery is returned as an `internal` stop (T29), like `pullCommitRun`.
- A raw backend read error is not a PortableError; PORTABLEMAP rows use a backend that answers no unit (`store-damaged`).

## Omissions
- S4-INTERRUPT(l) (K21c bulk commit of 60 units killed after the marker) not written (not in the brief's list).
- In-run (not recovery) b8 PortableError row not written; recovery b8 and r3 are covered (MB64, MB65 killed).
- MB79 and MB84 were not mutated separately (pre half and post half of the inlay body key), MB82/MB83 are Rust.
- No devSyncSandbox, no syncPullRows E2E/TABLE/GS (part c). S4b-WRITESET is an integration row over the file model; the
  recording store logs events (`events`) but the assertion is the power-loss state at N16/N21, not an event-by-event table.
- Commit deps still optional.

## Process notes
- Two of my own new files (pullRecovery.ts and pullRecovery.test.ts) were rewritten once with a PowerShell string replace
  and pullDurability.test.ts once; all are inside the write list, and I fixed one broken `${folder}` interpolation the shell
  swallowed in syncNativeFake.ts with Edit. No file outside the list was written. Scratch only under scratch2b.
- Pre-existing part a edits preserved; CRLF files kept CRLF (Edit preserves it), new files are LF.

## What part c still needs
devSyncSandbox; syncPullRows E2E/TABLE/GS rows (S4b-E2E, S4b-TABLE), S4-RESTORE/ALL guards, S4b-SHAREDUNIT diagnostic, K21c row,
in-run b8 PORTABLEMAP row, making the commit deps required, the answer to A1, and the Windows-host cargo run once.
