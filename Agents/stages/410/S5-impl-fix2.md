AMENDMENT REQUESTED (second section below, "Amendment", supersedes the Summary's test totals and the first amendment request): one test in syncSession.test.ts fails for want of a one-line view() setup in a file outside the write list.

## Summary

- G1 and the pullDrop half of C8 are fixed, with the other differences the comparison found.
- All 28 test files of src/ts/drive/sync/tests pass on the final tree.
- 30 new tests. Served the fake as it was before this remediation, all 30 fail, each by an AssertionError; the other 82 tests of the file pass.
- Three differences could not be fixed inside the write list; see "Amendment request".

## Comparison: state the fake keeps between commands

"Fixed" means changed in this remediation. Test names are in "Tests".

| State | Rust writers of its counterpart | Fake before | Result |
|---|---|---|---|
| running, token | open (busy if one is open); close_with (session-gone on another token or none); revoke_on_reload | close of a wrong token resolved | fixed (16 below, T28) |
| phase | open; next_phase per command; fail(); resume_published | no re-prepare; recover had no phase check | fixed (T20, T21) |
| machine snapId | begin_with, resume_published, repair_begin, new session | used the record pending's snapId | fixed (T8, T9) |
| verified links | mark_verified (from the verify's view); cleared by begin, repair_begin, fail, resume, advance, new session | taken from the root at publish/recover | fixed (T5) |
| open pack (heldPacks, heldOids, packClass) | finish_open; begin_with, repair_begin, fail, resume, new session clear it | survived open, repairBegin, verify failure | fixed (resetMachine; T18, T19) |
| streamed object | obj_open/close; cleared like the pack; blocks put_objects, put_assets, prepare, repair_end | survived a new session; blocked only objOpen | fixed (T17, T19) |
| pack class rank | open_object; reset by begin, repair_begin, resume, new session | none | fixed (T18, T20a) |
| view: roots, newer indexes | run_view and run_verify_with (pass and verify-failed, not on other errors) | only view() | fixed, G1 (T1-T4) |
| view: which objects are located | the same two | live folder | fixed for objects a pack publishes (T15); planted objects stay visible at once |
| view required | need, stage_objects, read_objects, locate, leaf_head answer order without one | none required | need, stageObjects fixed (T14); other three: amendment |
| pending packs (pendingOids) | add_pack (not in repair); begin_push/begin_pull carry; drop_pull, advance, advance_pull, replace_damaged end them; pending_packs reads push only | pullDrop kept them; counted under a pull pending; repair added to them | fixed (T10, T11, T24) |
| need's rule | view::need: location not in bad; no envelope opened | excluded damaged, ignored bad for pending | fixed (T12, T13) |
| verify closure | verify_run: opens pending packs only, then closure against bad; root must be a root of this snapId and folder | failed any damaged; ignored bad; accepted any intact root | fixed (T6, T7, T4) |
| bad | read_objects, leaf_head, stage_objects, verify add; a new location is good | reads added nothing; a put did not clear it | fixed (T16a, T16b) |
| seen | load once per session from the record; adopt (view, verify); persist_view_state (not on a newer view), written by the next record write or a close without discard; never by revoke | one permanent map | fixed (T29, T30) |
| record created by a view | persist_view_state makes one when seen is not empty | none | fixed (T29) |
| stage directories | ensure_stage_dir before the first object; cleanup_stages (recover, pull_begin not over damaged); remove_stage (drop, advance, over) | made only when something staged | fixed (T17a); others equal |
| tables | prepare, repair, advance write/remove; cleanup_tables in recover | recover removed none | fixed (T22) |
| record via repair_end/flush | repair_table only for a non-empty table and needs a base; add_pack needs a push pending | ensureRecord always; empty table stopped on a damaged record | fixed (T25, T26, T27) |
| pending, choice, mark, heldSides, flushOwed, verifyFailed, base, supersedes | begins, edits, both advances | same | equal (verifyFailed cap of 256 not modelled) |
| asideRecords | set_aside | same | equal |
| folder roots/objects, assets, folder model, flushLog | publish, finish_open, flush | same | equal |
| stageDamaged | a restage rewrites the file | mark stays | planted knob, described |
| knobs and recording (damaged, newerIndex, failVerify, failures, crashes, log, putLog, readRequests, oidCounts, closes, keyCopies, verifiedClosures, slotFiles, marker, initState, commitState) | none | n/a | no counterpart state to change |

### Differences left, described

1. readObjects, locate, leafHead answer without a view (amendment).
2. A concurrent call answers `busy` in Rust; the fake lets it run and sets `overlapped`.
3. No stop_writes after `newer` (accepted limitation).
4. Rust caches the record for a session; a test that edits `record`, `recordDamaged` or `recordNewer` mid-session is seen at once by the fake.
5. `bad` found by a read stays across sessions; Rust drops it if the session discards or is revoked before a write. A re-read finds it again.
6. An oid that was bad and is published again reads good at once; in Rust at the next view. Kept so syncRecovery's `damaged.has(side)` after a repair holds.
7. A record that only a view made stays after a discard close or a restart; Rust never wrote it (`missing`).
8. A prepare that fails on the record: Rust has already flushed the pack and written a table file; the fake has done neither.
9. pushPublishRoot checks the record before the phase (Rust: phase first), and pushVerify requires a usable record on the pass path (Rust reads it only for the pack list). Reachable only by planting mid-session.
10. repair_end keeps an old base table that a pending names; the fake deletes it. Not reachable, pending generations are always newer.
11. Not modelled: recover's temp and other-folder stage cleanup, the pruning of bad by listed packs, pack files.

## Fixes and tests

All tests are in syncNativePull.test.ts, describe "S5 (fake half): the fake answers as Rust where a later row rests on it". Rust function each expected answer comes from, then the mutant (the one fix reverted at load time) and its red assertion.

| # | Test (start of name) | Rust | Mutant: red result |
|---|---|---|---|
| T1 | a verify keeps the view it took (G1 row 1) | run_verify_with, preconditions | verify_keeps_view: 'not-fast-forward' to be 'resolved' |
| T2 | after a verify a pull without over (G1 row 2) | pull_refusal | same: 'resolved' to be 'order' |
| T3 | a failing verify keeps its view too (also firstSeen at verify) | run_verify_with, stop_newer | same: 'resolved' to be 'newer' |
| T4 | a verify reads the root again | verify_run | verify_reads_root: red |
| T5 | the advance takes the links of the root the verify read | mark_verified, BaseLog::advance | verify_links: [] to equal ['ccc...'] |
| T6 | a verify fails a closure oid whose location is bad | good_location | verify_bad: 'resolved' to be 'verify-failed' |
| T7 | a verify opens only the pending packs | verify_run, pending_packs | verify_opens_all: 'verify-failed' to be 'resolved' |
| T8 | the push machine keeps its snapId ... publishes | publish_root | machine_snap_publish: 'order' to be 'resolved' |
| T9 | a verify after a pull took the pending | begin_verify, BaseFile::advance | machine_snap_verify: 'verify-failed' to be 'resolved' |
| T10 | a dropped pull leaves no pack (C8) | drop_pull | drop_clears_pending: [false] to equal [true] |
| T11 | the packs a pull pending carries do not count | pending_packs | need_push_only: [false] to equal [true] |
| T12 | need uploads an oid ... location is bad | view::need | need_bad: [false] to equal [true] |
| T13 | need opens no envelope | view::need | need_unread_damaged: [true] to equal [false] |
| T14 | a session without a run view dedupes and stages nothing | run_need, run_stage_objects | view_required: 'resolved' to be 'order' |
| T15 | an object a pack published after the view | build_view, view::need, locate | unviewed: [false] to equal [true] |
| T16a | a read that cannot open an object | read_one, leaf_head, stage_all | read_marks_bad: 'ok' to be 'bad-only' |
| T16b | a pack that brings a bad oid again | good_location, locate | put_heals_bad: 'bad-only' to be 'ok' |
| T17a | stageObjects makes the stage directory | run_stage_objects | stage_dir_first: [] to equal ['ttt...'] |
| T17 | a new session holds no streamed object | SessionState::open | open_resets: 'resolved' to be 'order' |
| T18 | a repair starts over at the first pack class | repair_begin | repair_resets: 'order' to be 'resolved' |
| T19 | a streamed object that is open holds off | put_objects, put_assets, prepare, repair_end | stream_put, stream_assets, stream_prepare, stream_repair_end: each 'resolved' to be 'order' |
| T20a | the pack classes go one way | open_object | rank: 'resolved' to be 'order' |
| T20 | a prepare may be asked again | next_phase | reprepare: 'order' to be 'resolved' |
| T21 | recover is order while a push is under way | run_recover | recover_phase: 'resolved' to be 'order' |
| T22 | recover removes the table files | cleanup_tables | recover_tables: tablesRemoved mismatch |
| T24 | the packs of a repair are named by no push pending | finish_open | repair_names_no_pack: ['pack0...'] to equal [] |
| T25/T26 | the end of a repair looks at the record only for a table | repair_end, set_base_table | repair_end_empty: 'base-damaged' to be 'resolved'; repair_end_base: 'resolved' to be 'order' |
| T27 | a pack that closes after a pull took the pending | add_pack, finish_open | flush_over_pull: 'resolved' to be 'order' |
| T28 | a close of a token that is not the open session | close_with | close_gone: 'resolved' to be 'session-gone' |
| T29 | a view that notes a damaged file makes the record | persist_view_state, run_held_side | view_makes_record: 'order' to be 'resolved' |
| T30 | a sighting is kept by a record write or a close | load_view_state, flush_base, close_with | seen_discard, seen_newer: 2 to be 1; seen_record_write: 1 to be 2 |

G1 row 3 (recover answers present) rests on the same snapshot refresh as rows 1 and 2; it has no test of its own.

The per-fix mutants ran before the last edit (dropping the guard on three commands and the syncPullRows fixture), which did not touch their code. view_required, unviewed, need_bad, verify_keeps_view and `pre` ran on the final tree.

## Older tests changed (fixtures only, no assertion changed)

Each relied on an answer Rust does not give.

- syncNativePull.test.ts, `opened()` of the N7/N8/N12 mirrors: takes a view (locate, leafHead, stageObjects).
- syncNativePull.test.ts, `packed()`: views after the prepare (need over objects just published).
- syncPush.test.ts "an oid R holds whose only locations are bad is uploaded again": `readHeads(leaf)` after planting damage; `need` alone never opens an envelope.
- syncPushRows.test.ts "a parent oid whose only location is bad is not carried": `readHeads(literalOid)`.
- syncRecovery.test.ts "a reused oid that lost its only good location": `readHeads(reused)`; "a second push verifies the oids it did not upload": `leafHead` inside the verify hook; "a missing leaf and a damaged side": `readHeads(side)`. verify_run opens no envelope outside the pending packs.
- syncPullRows.test.ts "a snapId that names no root, and one that names a damaged root": one session views first, so the record a view makes exists before the "record unchanged" comparison.

`FakeSyncNative.readHeads` is a new helper that runs sessionOpen, view, leafHead, sessionClose. The tests themselves are otherwise unchanged.

## Amendment request

- Failure: the fake answers readObjects, locate and leafHead with no run view; Rust answers `order`.
- Causal link: with the guard on them, pullTree.test.ts (13), syncPull.test.ts (10, approximately; 24 failures across the batch) and pullClasses.test.ts (18) fail with `order`, because their setup calls `sessionOpen` and never `view`. Those files are outside my write list.
- Correction: add `await native.view(token)` after `sessionOpen` in those three setups (pullTree one site, pullClasses three, syncPull one), then add `this.requireView()` to the three fake commands and widen T14.

## Commands and results

Worktree root, one run at a time, memory checked before each (at least 5 GB physical and 6 GB commit).

- `node node_modules/vitest/vitest.mjs run <5 files> --maxWorkers=2`, six batches, 28 files, all exit 0: 399, 313, 105, 138, 71, 30 passed (1056 tests).
- `MUT=<name> node node_modules/vitest/vitest.mjs run --config %TEMP%\risu-b715\sync5\fix2\mut.config.mjs --maxWorkers=2`: `none` 112 passed; `pre` 30 failed, 82 passed; per-fix results above.
- `git diff HEAD --check`: clean. No mixed line endings in the test folder.
- Not run: pnpm check, cargo, build. Type correctness of the changed test files is therefore unchecked.

## Added lines (against the tree before this remediation)

syncNativeFake.ts +208 -72; syncNativePull.test.ts +314 -1; syncPullRows.test.ts, syncPush.test.ts, syncPushRows.test.ts, syncRecovery.test.ts: a few fixture lines each.

Scratch: C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\fix2 (pre-change copies, mutant config, logs).

## Amendment (dispatch sync5-fix3)

### Changes
- syncNativeFake.ts: `this.requireView()` is the first statement of readObjects, locate and leafHead (Rust run_read_objects, run_locate, run_leaf_head answer `order` without a view). Difference 1 of the list above is closed.
- syncNativePull.test.ts: T14 widened to all five commands and renamed "a session without a run view dedupes, stages and reads nothing: each command is order". One new test, "after a verify of this session recover is order on a pass and verify-failed on a failure".
- pullTree.test.ts (one site), pullClasses.test.ts (three), syncPull.test.ts (one): `await <native>.view(<native>.sessionToken())` added after `sessionOpen`. Six added lines in all, no assertion changed.

### G1 row 3: `present` cannot be reached in Rust
The gate 2 row "after verify, recover: Rust present" does not hold for a verify in the same session. run_recover allows only the phases Idle, Advanced and Failed (besides requiring a view). A passing verify leaves Verified, so recover is `order`. A failing verify leaves Failed, but it records the snapId as verify-failed, and run_recover answers `verify-failed` before it looks at the roots of the view. After the advance there is no push pending (`none`). A new session starts Idle but has no view, so it must take a new one, and the verify's view is gone. So the snapshot a verify takes is never what decides `present`.
The new test pins the two answers that are reachable. It is a compatibility guard for G1 (it passes with or without the snapshot refresh), and is red under the recover_phase mutant.

### Red results (load time, `mutrun.sh`, syncNativePull.test.ts)
- none: 113 passed.
- view_readObjects, view_locate, view_leafHead (one new guard removed each): 1 failed, the widened T14, "expected 'resolved' to be 'order'".
- recover_phase: 2 failed, T21 and the new test, same assertion message.

### All 28 files (`full.sh`, batches of at most 5, `--maxWorkers=2`, memory checked before each)
1. syncNativePull syncVectors syncPushRows syncRecovery syncPush: 400 passed
2. syncPullRows pullRecovery pullDurability pullCommit pullCommitHold.svelte: 313 passed
3. syncPull syncSession syncView baseRecord pullTree: **1 failed**, 104 passed
4. pullWriteSet pullClasses syncSides syncTable syncKeys: 138 passed
5. syncDet buckets inlayPlain localState portable: 71 passed
6. snapshotRoot stateDigest tips: 30 passed

Total 1056 passed, 1 failed. `git diff HEAD --check` clean, no mixed line endings.

### The failure, and the request
- Test: syncSession.test.ts, "the pull commands are serialized with the rest: a wrapper exists for each and a call through it reaches the native".
- Cause: it opens a session and calls `locate(1, [])` without a view; the fake now answers `order`, as Rust does. Same reason as the granted sites. My earlier list of sites missed it.
- Correction: in that test, add `await native.view(native.sessionToken())` before `const serial = serialNative(native)`. No assertion changes.
- Checked at load time without editing the file (scratch `sess.config.mjs`): syncSession.test.ts 13 passed.
- I did not edit the file: it is not on the write list.
