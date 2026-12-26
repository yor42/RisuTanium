[EDITORIAL]

# Gate 2, PR 2 of S6 (#3023: page half of #2586, and all of Check and repair), round 1

Commit reviewed: `146bd864389293969da97a8d0804d5ef27feced3`, against `origin/main` (33 files, 2,682 insertions, 171 deletions). `git diff --quiet 146bd8643 -- src src-tauri` was clean while I read and ran tests. Two untracked Markdown files (`S6-dispositions.md`, `S6-mutants-2.md`) are not part of the commit; I read the first one only as background.

Paths: `rs/` = `src-tauri/src/sync_folder/`, `sync/` = `src/ts/drive/sync/`, `D` = `Agents/stages/410/DESIGN.md`.

## Summary

- **Central question: I found no sequence** outside E1 to E4 and the rulings in which a Sync, the clean-up or a Check deletes or moves something another PC still needs, or changes the outcome, base, pending or held stores of a Sync that was already published. This comes from reading the paths, not from a proof, a native run by me or a real sync client.
- **No SUBSTANTIVE finding.** Five EDITORIAL ones: three comments, one DESIGN sentence and the stage handoff say something the code does not do.
- **Not finished when I wrote this:** CI of this commit (only the label job had passed) and the PC rows D6, D14 and D15 (retention half). My verdict does not replace them; see "Before the merge".
- Nothing in the app reaches this code yet. `syncRun`, `syncCheck` and `syncClean` are imported only by `devSyncSandbox.ts` (grep over `src`, tests left out).

## Findings

**F1. EDITORIAL, fix-in-this-PR. The comment on `BadSet` leaves out an effect.** rs/view.rs:100-102 says that calling more places bad "only makes a push upload it again and a read try it last". It also makes the walk count those objects as missing: `Walk::name` (rs/gc/mark.rs) then sets `unknown`, which takes the ages of whole packs and stops deletes as `incomplete`. The row `s6_badfull_the_delete_gate_sees_the_gaps_and_the_record_still_writes` asserts that effect. The behaviour is right and only delays. Closure: name the third effect, or drop "only".

**F2. EDITORIAL, fix-in-this-PR. "Nothing more is written" is not true after a sweep that stops for `newer` or `set-up-twice`.** `stop_all` (rs/gc.rs:1075-1076) says so, "the close included". The close does write nothing. But `withWriteBack` runs next (sync/syncRun.ts:176-177), and its `heldSide` goes through `edit_pull` and `write_record` (rs/pull.rs:253, 97). Those judge the run's older view and do not ask `writes_stopped`.
- How a user gets there: a store left half written by an earlier pull, and another PC's newer sync or a second marker arriving between this run's last view and the sweep. Rare.
- What is lost: nothing. The store is whole again and the record says so. Skipping the write would leave the store broken until the app is updated, so the behaviour is the better one. D's I12 ("judged by each command from its own view") also fits it.
- Closure: say in the comment that the sweep and the close write nothing more, and that the write-back of a held store may still write its entry.

**F3. EDITORIAL, fix-in-this-PR. D 2.3 (line 274) contradicts the new label.** It calls every damaged root "still arriving" while it is new, seen in fewer than 2 runs or younger than T, and it counts a root whose inner ids disagree as damaged. `unreadableOf` (sync/syncCases.ts:84-99) now never labels a root that Rust opened and whose body the page refuses. Closure: add that exception to the sentence.

**F4. EDITORIAL, fix-in-this-PR. The comment on `withSweep` is wrong for part of its runs.** sync/syncRun.ts:203-204 says "The Sync has published by now". A run that found nothing to do has published nothing and is swept too (Rust answers `not-verified`). Closure: "What the Sync did stands by now".

**F5. EDITORIAL, fix-in-this-PR. `STAGE_HANDOFF-S6.md` in this commit describes the state before this PR.** It says that the plan wins over DESIGN sections 0.2 and 6, that the app calls none of the native half, and that nothing is deleted before PR 2. Plan stage 2c also asks for the S7 obligations in it. The second obligation matters: `syncRun` now sweeps always and has no switch, so **the S7 change that connects `syncRun` to the app also turns the automatic delete on**. The plan allows that only after a real-client row has passed. Closure: update the file before the merge and say this in plain words.

## Survivor named in the prompt

K9a is settled. `S6-mutants-2-second.txt` shows it killed by the added `index` row of `s6_check_stops_a_higher_max_and_a_marker_copy_stop_the_begin_and_nothing_more_is_written`. The first survival was a real gap in the test, not an equivalent mutant: only an index of a later format reaches that guard alone. K9b, K9c and K9d were killed again in the same run. With that, all 20 native mutants of the first list are killed (log read, not rerun by me).

## Evidence, by question of the brief

1. **Attach point.**
   - One call, for `done` and not `pulled`, after `rows()` and before the write-back. It covers push, resolved, adopted and unchanged, and a superseding root published in a later run. Ask, stopped, declined and pulled do not sweep.
   - Rust decides whether it may delete: `published` must equal the record's base. Every begin (push, pull, repair) and a failed verify clear `published`; only `run_advance` sets it. So an adopted push followed by an own-tip repair answers `not-verified`.
   - The write-back still finds its copy, because every pack with a held store's target is pinned (rs/gc.rs:354-365).
   - A sweep that stops, a revoked session or a kill leaves the base advanced and the pending cleared, since both were on disk before the sweep.
   - Every `SyncNativeError` and a rejection that is no bare code become `{stop:'io'}`. An `Error` of another class propagates.
2. **Check, native.**
   - The list holds the places of `live`, the places in `bad` and all places of a wholly bad pack. The begin goes through `look_only`, so it takes and never gives.
   - `take_check` and `set_published(None)` drop the list as claimed. A failed step ends the Check and keeps what it found.
   - A pack that is locked or gone is `unchecked` and keeps its part of `bad`. A folder that cannot be listed answers `io`.
   - A pack that turns wholly bad in the middle of a Check loses the mark only when every place of it was listed.
   - An S5 build skips `"*"` and drops the mark. No new top-level member.
   - Memory: one chunk per read. For 450,000 assets the lists are some tens of MB (INFERRED from the struct sizes, not measured).
3. **Check, page.**
   - It looks again after the build and stops for `newer` and marker copies before `repair_begin`.
   - It writes no root, no pending and no table (`keep` sends an empty table to `repair_end`). In repair mode `finish_open` does not add packs to the pending record (rs/push.rs:561).
   - Only `leafHead` with `ok` counts, after a new view; places not in `bad` are tried first.
   - `leafHead` sends its oids in batches of 512, so a large repair does not hit the request limit.
   - The counts are right in every branch I followed: cancel after a step, on the last step and at low space; a changed source; a failed proof; `unchecked`; `incomplete`. An error is always a stop.
   - `repairOwnTip` gives the same numbers, table and order as before the split.
4. **Uploads by Check are safe.** An object found damaged or missing is in use, so a pack that holds it again is live in every PC's walk. A lone `.rtp` that arrives first starts a new age. Pending packs of a push or pull are not touched. If the sync that named the object has left meanwhile, the new pack simply ages.
5. **Low space.** `pull_free` asks the sink for the folder's own path. A size that cannot be read is null and asks nothing. The command fails only when the session is gone or the app folders have no path; the push then stops before its begin, so nothing is half done. A push made no such call before.
6. **`unreadableOf`** has one caller in the app code, `Run.unreadable` (sync/syncRun.ts:716), and it passes `state` through.
7. **Compatibility.** The reply types equal the Rust shapes and are bound by vectors on both sides. The two commands are registered in `lib.rs`. The fake keeps one place per oid and scripts the sweep. That is enough for the page rows; the rule about several places is tested in Rust.
8. **Tests.** Each PR 2 row of the plan has a test that can fail. S6-LABEL is a real reproducer by the stage report: the old condition fails two tests. DIAG-4 is a PC measurement and has not run.
9. **DESIGN.** Sections 0.1, 0.2, 2.1, 2.5, 4, 6, 6.1 and the invariants match the code where I compared them, except F3.

**What was run**

| Check | By | Result |
|---|---|---|
| vitest through the queue: syncCheck, syncSweep, syncClean, syncRecovery, syncVectors | me, on this commit | exit 0, 285 of 285 passed |
| vitest through the queue: syncRun, syncCases, syncOwnPacks, syncNative, syncPush | me, on this commit | exit 0, 252 of 252 passed |
| Native mutants | logs read by me | first run 19 of 20 killed; second run K9a to K9d killed |
| Page mutants | stage reports only | claimed killed; I did not rerun them, because that means editing repository files |
| cargo, `pnpm check`, build | not run by me | the brief allows no cargo or builds |

## Before the merge

- CI of this commit green, Rust and `pnpm check` included. No coder or reviewer has run `pnpm check` for the page stages, so CI is its first run.
- PC rows D6, D14 and D15 (retention half), and what they show about `io`, `vanished` and roots that arrived during a session.
- The PR body still has the draft text of stage 2a.

## Rare recoverable cases for the PR body, one line each

- On a PC whose sync record is damaged, a Check that finds something this PC could repair ends with the stop `base-damaged` and no report; after a Sync it works.
- An object that is damaged, not on this PC, and named only by a sync this PC ignores (its own failed one) or by none, appears in no number of the report.
- A damaged place of an object no sync uses is reported damaged even if a good copy lies in another pack; at worst one spare copy is uploaded, and it ages out.
- `incomplete` stays set after a Check that itself cleared or repaired the cause; a second Check shows the clean result.
- After more than 2,048 damaged places, packs checked earlier in the same run can stay marked as wholly bad; deletes wait and healthy objects may be uploaded again.
- A newer sync that arrives between the repair and its proof is not judged by that Check; the next command stops on it.
- A sweep that meets a newer sync still lets the write-back of a half-written store finish (F2).
- A Check counts as one of the two runs of the "still arriving" label.
- Items 1 to 7 of the limitations in `S6-dispositions.md` match the code as far as I read it.

## Maintainer questions

None.

## Non-blocking improvements

- A native row that a pull begin drops the Check's list; push and repair are covered, and the code does it (rs/pull.rs:159).
- Give the report one number for "damaged and not on this PC", so the second rare case above is visible. Cost: one field.

Artifacts: this report only. No repository file changed, no scratch files.
