[EDITORIAL]

# Gate 2, PR 1 of S6 (#2993: native half of #2586, and #2908), round 1

Commit reviewed: `0e0c155d7ca74847f28aa2b831e2e3f570a9eb2a`, against `origin/main` (56 files, 14,054 insertions, 276 deletions). Tracked files equal the commit. `Agents/stages/410/STAGE_HANDOFF-S6.md` appeared untracked during the review; it is not mine and was not reviewed.

## Summary

- **Central question: no sequence found** outside E1 to E4 and the rulings (MC-16620 to MC-16628) in which this code deletes or moves a file another PC still needs. This is from reading every unlink and move, not from a proof or a real sync client.
- **No SUBSTANTIVE finding.** Four comments say more than the code does, and one test list is written by hand. None changes behaviour.
- The tests can fail. The mutants I judged from source are either equivalent or a harmless gap. The rerun log shows C-newer, G-stray and L1a killed.
- Paths `rs/` below mean `src-tauri/src/sync_folder/`.

## Findings

**F1. EDITORIAL, fix-in-this-PR. False comment on the unlinks.** rs/gc.rs:19 says "Every unlink goes through `unlink`" and rs/gc.rs:614 "The one unlink of this module". `unlink_stray` (rs/gc.rs:624-626) calls `delete_stray_if_size` itself. The test hook in `unlink` therefore does not see the delete of a stray either; the stray tests check that the files exist instead, which is sound. Closure: name both functions.

**F2. EDITORIAL, fix-in-this-PR. False comment on `Retention.io`.** rs/retention.rs:29 says "A read failed, or a record write of this session did". The field is filled only from how the walk ended (rs/gc.rs:827). The failed write is judged separately, before `plan`, in `run_sweep` (rs/gc.rs, the `planned` branch). The behaviour is right. Closure: drop the second half or name the caller.

**F3. EDITORIAL, fix-in-this-PR. Wrong row list in a test header.** rs/gc/tests_sweep.rs:2 lists S6-LOSS and S6-RULES-AGE; those tests are in rs/gc/tests_sweep_age.rs, whose header also lists them. Closure: remove the two names.

**F4. EDITORIAL, fix-in-this-PR. Comment on `published` is a little too strong.** rs/session.rs:175 says it is "cleared by every begin". A push or repair begin that its preconditions refuse returns before the clear (rs/push.rs:1244-1253 and the same order at 1995-1998). Harmless: a refused begin wrote nothing, the record's base still equals `published`, and a `newer` refusal stops the session's writes, so the sweep answers `io`. Closure: "every begin that is let through".

**F5. EDITORIAL, known-limitation. The stop codes in S6-WIRE are hand-written lists.** rs/tests_vectors.rs:2523-2526 and the clean list beside them are not derived from the code. A new Rust stop added without the list would not fail a test. I compared all three lists with the stops the code returns today: they agree (14 sweep, 9 retention, 14 clean). Only an unknown message on the page is at stake.

## Evidence: every unlink and move in the sync folder

Found by a search over all non-test code for sink deletes, moves and file-system removals.

| # | Unlink or move | What proves it safe | Crash just before / just after |
|---|---|---|---|
| 1 | Old root, retention (rs/gc.rs:1018 through `unlink`) | Writes not stopped and `published` equals the record's base (971-989). New view with an empty cache. `look_again` takes ages and writes the loss first. A failed record write gives `io`. `retention::plan` (rs/retention.rs:41-91) stops on an unreadable root or missing head, and keeps the head, its two newest ancestors, tips and every root that pending or choice names. Size must match | Root still there / root gone, its packs still there and not ripe through this step alone |
| 2 | Due pack, half file, another PC's temp (rs/gc.rs:945 through `unlink_files`, 636-652) | The key was due at this Sync's first look (583). A second new view and take (1034-1048). `write_failed` and `gate` (1050). Still unused, same sizes, not in use, and no gap for a file that is not whole (926-932) | Nothing changed / `.rti` goes first, so a lone `.rtp` stays as a half file and gets a new age |
| 3 | Clean-up of a pack, half file or temp (rs/clean.rs:382, same `unlink_files`) | The list is built again in the same call (340). Exactly one match by kind, name and size (345-354). Gate open, unused, due (209-215). `stop_for_all` (264) | As 2 |
| 4 | Clean-up of a stray (rs/clean.rs:372) | Same matching. Gate open and nothing missing (191). Not held as the only copy of an absent root (188). Never `keys/`, the top level, a folder or a link (rs/gc.rs:392) | Stray there / gone |
| 5 | Move of a root (rs/clean.rs:366, `set_aside` at rs/sink_desktop.rs:632) | Damaged or refused, due, and not the base, a pending or a choice root (155-175). Read once more directly before | Old name / new name; on the hard-link path possibly both, and the next try takes `.2` |
| 6 | Move of an index (rs/clean.rs:370) | Damaged, due, not in `pending.packs` (178-183). Read once more directly before | As 5 |

`set_aside` checks the size, never replaces a file, and answers `Moved` only when the old name is gone. It does not flush the directory, so a power loss can undo a move; nothing is lost. The other removals (own temp files, local tables, stages, slots) are not changed by this PR.

The four dangers in the question:
- **Still needed by another PC:** protected while any present root names it, through the walk in 1 to 3.
- **Sync has not arrived:** protected by the 7 days and 24 hours, the absence rule, `no-head`, and `arriving`.
- **Named by a pending push or an interrupted pull:** pinned by `pending.packs` of either kind, held targets, packs published in this session and `recorded_roots`.
- **Only unreadable here:** a file that cannot be read is moved, never deleted. An unreadable root or tree makes the use unknown and stops the file deletes.

## Evidence: the other questions

1. **TAKE and GIVE.** `look_and_take` (rs/gc.rs:500) is the only caller of `mark`. It takes after every walk except E1, and writes the loss to disk inside the same step. `first_look` is the only giver, once a session, and only when `may_count` answers Count; it empties `due` when the write failed. One `BaseStore` serves the session and every record write goes through it, so `write_failed` holds for the whole session. Push, pull and repair begin and a failed verify clear `published`; only `run_advance` sets it.
2. **Clean-up and `set_aside`.** Right, as in the table. The Windows and Linux paths were read, not run by me.
3. **#2908.** A begin leaves out the packs whose index is damaged in the run's view, in the one durable record write (rs/push.rs:1247-1254), also over an interrupted pull. The first view drops the record's packs from the shared cache, so damage at the same size is seen. No file is deleted and an open choice is untouched.
4. **S5 compatibility.** No new top-level record member. `classifyRoot` does not judge `max.deleteRules`. A superseding root raises a missing or lower number and keeps a higher or unreadable one. An S5 build ignores `risutanium-set-aside`.
5. **Tests.**
   - The plan's PR 1 rows have tests that can fail. The shape test over all of `WALK_TABLE` uses the real writers in both layouts, and has two controls that show a wrong rule is seen.
   - **C-used, A25-due, ret-tips:** the "equivalent" claims are right. The take of the same look already removed that entry; the remembered failed write stops the sweep anyway; a root rules (a) or (b) can delete is always named by another root, so it is never a tip.
   - **C8b:** a real gap (the clean-up storing `bad`), but it deletes nothing. Not blocking.
   - **C-newer, G-stray, L1a:** each is killed by the added row meant for it, per the rerun log. W1 (a renamed reply field) is killed too.
   - **G-A31, G-C7 and C8a** are in no mutant list I found. From reading (INFERRED), `s6_loss_is_on_disk_before_the_first_unlink` and the `s6_clean_allroots_` and `s6_clean_apply_` rows would kill them.
   - The TypeScript mutants G-V6 and the four G-R5 forms have a script but no result I found. From reading, S6-FROZEN and S6-RULES-TS would kill G-V6 and "number not written" (INFERRED).
6. **Page side.** The reply types and stop unions equal the Rust shapes. The fake's begin leaves out damaged packs as Rust does.
7. **Comments.** True where I checked them, except F1 to F4.

**One suspicion dropped.** Rust's JSON reader refuses a text with half an emoji, which the page accepts, so a device name cut that way could make a healthy root look refused. It cannot reach the folder: `publish_root` (rs/push.rs) parses the body with the same reader and answers `BadRequest` first. S7 should still cut device names at whole characters, or the push fails.

**What was run**

| Check | By | Result |
|---|---|---|
| vitest through the queue: syncMarkShape, snapshotRoot, syncOwnPacks, syncVectors, syncNative, syncSupersede | me, on this commit | exit 0, 299 of 299 passed |
| Rust check on this commit | CI, log read by me | success; 2261 passed, 0 failed, 6 ignored, and a second set with 5 passed |
| Mutants C-newer, G-stray, L1a, W1 | CI on the scratch mutant branch, log read by me | all killed; the unmutated `s6_` base had 132 passed. That run is red because its driver test reports failure |
| cargo, `pnpm check`, build, other mutants | not run by me | the brief allows no cargo or builds |

## Open items

- The rest of the CI run on this commit (unit tests, `pnpm check`, build) was not read by me; the coordinator reads it.
- No real sync client and no Windows sharing conflict was tried. The device rows of the plan cover that.
- The PR body still has its placeholders for limits, Gate 2, evidence and checks.

**Rare cases for the PR body, one line each (all recoverable or only delay a delete)**
- E1 to E4 (already item 5 of the draft).
- Two strays of the same name and size in different folders are never deleted by the clean-up.
- A stray in `snapshots/` whose name holds an id of an absent root is held; the user can delete it by hand.
- A held copy of an absent root does not protect the packs that root needs.
- A place once recorded as bad keeps the use "unknown" until Check and repair (PR 2); this only stops deletes.
- A half file that becomes whole at the same sizes keeps its age; it must still be unused when it would go.
- After a long absence the first look already moves the time of the last Sync, so the sweep shows no `absence` stop; it still deletes no data.
- A completely full local disk makes the clean-up answer `io`.
- A move by hard link whose old name cannot be removed leaves two copies, and a power loss can undo a move.
- An unknown workspace field that looks like a reference keeps the sweep on `incomplete` until the field is removed.

## Maintainer questions

None.

## Non-blocking improvements

- Add G-A31, G-C7, C8a and the TypeScript mutants to the next mutant run, or say in the PR body that they were not run.
- Derive the stop lists of F5 from one Rust constant or enum when PR 2 touches them.
- A one-line test that the clean-up does not store `bad` would close C8b.

Artifacts: this report only. No repository file changed, no scratch files.
