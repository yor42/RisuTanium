[APPROVE]

# Gate 2, round 1: #3095 (stage 1 of #2588), draft PR #3103

Read: commit `4d6db84df56ad1361173397948868f478960799a` against base `3fc3b7c04`, `git diff -- src-tauri`. GitHub reports the same hash as the PR head and as the commit of the Linux test run.

## Summary
- No finding. I found no order of lost replies, late landings, kills or second devices that loses, replaces or tears a pack, index or sync, or that reports a false success.
- The core rule's three questions: saved data at risk, no. Key leak or outsider, no. App stuck, no.
- **My own mutants and probe tests did not run.** The build never got a slot: free RAM stayed at 10 to 11 GB, below the 14 GB that `heavy.py` asks for. I waited the full 40 minutes and tried once more without waiting. What I say about surviving mutants below is reasoning.
- **The compiled test program named in the brief is not this code.** Its self-test check behaves like coder 4's last mutant (details under Evidence). Nobody should cite it as a run of HEAD.
- Not covered by this review: the Android compile and the Note 9 rows G1 to G10.

## Findings
None.

## The seven checks

**1. SafSink orders** (source: sink_saf.rs, tree_write.rs, plugin.rs, SafTreeOps.kt, SafTreePolicy.kt, fsp.java)

| Order | Result |
|---|---|
| Rename reply lost, rename done | One look at `tmp/` (final name, tracked length, old name gone), then the move goes on |
| Rename reply lost, not done or landing later | `io`; at worst `tmp/<final name>` appears later |
| Move reply lost, move done | Success only when the target has name and length and `tmp/` no longer lists it |
| Move reply lost, landing later | `io`; the complete file can appear later. Accepted limitation |
| Rival under the final name before the check | `exists`, rival unchanged, temp gets its name back |
| Rival between check and move | Android refuses, Kotlin says `uncertain`, answer `io`, both files stay |
| Rename back | Runs only when the move is proven not to have happened. Its own failure changes no answer |
| Kill at any point | Leaves `tmp/<tag>-<id>.part` or `tmp/<final name>`, never a partial final name in `packs/` or `snapshots/` |
| `create_exclusive`, reply lost | `io`, never `exists`. An empty marker or key can stay. Accepted limitation |
| `create_exclusive`, write or flush fails | The file this call made is removed by name; `io` whatever the removal answers |
| Two devices make one shard | The second look accepts the exact folder. A stray `ab (1)` can stay. Accepted limitation |

- Android's create, rename and move never write over a file that is there when they check (`createNewFile`, `buildUniqueFile`, `after.exists()`). The gap between check and rename is the accepted provider race and needs an equal random 26-character id.

**2. Wrongly empty, short or sizeless listings**
- Empty root: five queries plus the root's own row, before `init_begin`, `init_commit`, session open or the slot list can use it.
- Empty sub folder: its own row must be a folder. A listed sub folder that is "not found" is `io`.
- A missing size is `io` wherever a size is used. It is ignored only for dot names and foreign top-level files, which `classify` drops.
- Deletes: `slots_prune` needs the kept key in the listing, so a short `keys/` listing never removes the last key. `delete_if_size` proves an absence by query before it says `Absent`.
- `read_range` says `NotFound` only after a query by id and an answer from the root.
- No overwrite follows from a wrong listing, because no create or publish replaces a file.

**3. Delete guard.** Every production caller of a delete or a set-aside:

| Caller | On a phone |
|---|---|
| gc.rs, retention and `delete_due` | Behind the `phone` stop, and refused by the sink |
| clean.rs, `move_aside`, `unlink_stray`, `unlink_files` | Behind the `phone` stop, and refused by the sink |
| base.rs, `cleanup_own_temps` (from recover) | Own tag only |
| slots.rs, `init_commit` undo (2) and `slots_prune` (1) | Key files, MC-17320 |

- `push.rs`, `pack.rs`, `pull.rs`, `check.rs` and `view.rs` call no delete on the sink. Enumeration COMPLETE for `sync_folder/*.rs` without tests.

**4. FolderSink, openers, stops**
- Each enum arm passes the same call to the inner sink, `sync_dir_soft` included. `open_bound` is the only production opener and builds only `Desktop`, at the same place and with the same error mapping as before.
- On desktop the two new checks are a constant `false` and make no call to the folder. `run_apply` calls its extra `checkpoint` only on the phone branch.
- `FolderSink::Saf` is built only in tests. All sync folder commands keep their desktop gate, so nothing uploads from Android.

**5. saf_tree**
- `write_create_exact` calls `create_exact_in` with `Replace`: same calls, order, mode "wt" and answers. The body is otherwise unchanged.
- `cut`, `query_by_id`, `list_strict` and `open_read_by_id` are new and have no caller among the assistant folder verbs. `TreeIo::list`, `row_of`, `to_entry` and the write verbs are unchanged.
- The Windows branches of `adopt_fd` and `read_at` are `cfg(all(test, windows))`. A release build answers as before.
- `SafSink` counts on its own `Outstanding`, so a sync does not hold up an assistant's undo.

**6. Self-test**
- Registered only under `all(feature = "measure", target_os = "android")`; the module only under `any(test, feature = "measure")`. `measure` is not a default feature. It does not reach a release build.
- It needs a folder the app already holds, whose last component is exactly `adbg-synth-syncsaf` and whose top level holds only the sink's own names. A refusal happens before any changing call.
- All writes and deletes go through that one tree. `clean` removes only names the self-test makes, and the marker only with the self-test's bytes. It deletes no folder.

**7. Tests**
- Reading: the tests assert what their names say. The two `phone` tests compare the total call count, so "list first, then stop" would also fail.
- The coders' mutant logs show a failing test for each planned mutant I looked up (`code2-mutants.txt`, 34 entries, all `FAILED`). I read these logs; I did not repeat the runs.

## Non-blocking improvements (advisory)
Reasoned, not run. The source is right in each case; only a test is missing. Cost to the user: none.
1. **Same-length rival.** `moved` also asks that `tmp/` no longer lists the file. No test needs that part: the rival test uses 5 bytes against 4, so the length check already answers. A rival of equal length would cover it.
2. **Removal "whatever its size".** `create_final` deletes its failed file without a size check. The tests only leave an empty file, so a delete that expects size 0 would pass too. A file that holds some bytes would cover it.
3. **Flush before publish.** `sync_all` really flushes, but no SAF test would notice if it did not.

For #3096, not this PR: the note "the effects are repeated uploads or a sync recorded as failed" may be too narrow. In `syncPush.ts`, an asset that must be uploaded again but is not readable on the phone is left out of the new sync (`outcome.status` neither `ok` nor `changed`). With a shard that wrongly looks empty, that could apply to an asset the folder does hold. I traced only that branch, not what a PC then does. No phone can upload in this stage.

## Maintainer questions
None.

## Rebuttals from the previous round
None; this is round 1.

## Accepted limitations checked
Records: PLAN-S1.md "Risks and trade-offs" and its last section, S1-gate1-r1.md, PR body. Still as described: kill in the publish window, provider race, lost reply at marker or key creation, sub folder that cannot be opened, stray empty folders, no folder flush, late landing, names without text form (MC-17321).

## Evidence

**Executed or observed**
- Linux CI on this exact commit: `cargo test` 2,414 passed, 0 failed, 9 ignored. The log shows `tests_sink_saf`, `tests_folder_sink` and `tests_selftest_saf` passing. All other PR checks pass; one is skipped ("Write guard on Linux (pwsh)").
- The existing test program `alib-6d67d34f6b02be41.exe` (built 08:49, before the commit at 08:50):
  - `saf_tree`: 187 passed, 0 failed.
  - `sync_folder`: 719 passed, **1 failed**, 4 ignored: `the_check_fails_on_a_pack_that_is_not_what_its_name_says`.
  - The failure repeats every time and only for "wrong byte": the check counts a pack with a changed byte as complete.
  - Coder 4's last mutant, `no-bytes`, removes exactly that comparison, and its log is also from 08:49. HEAD has the comparison, and the same test passes on Linux. So the program is that mutant's build, not a defect of HEAD.

**Read:** the whole diff; sink.rs; the relevant parts of slots.rs, push.rs, pack.rs, gc.rs, clean.rs, base.rs, session.rs and sink_desktop.rs; tree_io.rs, wire.rs, tree_write.rs, plugin.rs; SafTreeOps.kt, SafTreePolicy.kt; fsp.java; part of syncPush.ts; the four coders' reports.

**Not run:** any build of HEAD on this PC, `cargo check --features measure` (the coder's side has a finished log, `main-check-m.log`), my 17 switched mutants, my 9 probe tests, anything on Android.

## Artifacts (all under C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf/)
- `g2copy/`: `git archive` of HEAD, unedited.
- `g2probe/`: `edit.py` (mutants switched by the variable `G2_MUT`), `tests_g2.rs` (late landing, rival and partial-write probes), `build.sh`. Never compiled. To run: `python heavy.py <minutes> g2copy/src-tauri g2probe/build.log <bash.exe> g2probe/build.sh`.
- `target-g2/`: about 4 GB of copied dependencies, safe to delete.
- `scratch/g2_flake.txt`, `g2_flake2.txt`, `g2_flake3.txt`: output of the repeated failing test.
- Nothing in the repository was changed. `Agents/stages/2588/STAGE_HANDOFF.md` became modified during the review; that was not me.
