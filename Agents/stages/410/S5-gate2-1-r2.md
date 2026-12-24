[REJECT]

# Gate 2, round 2 (remediation re-check): PR 1 of #2585 (#410 S5)

Snapshot: uncommitted tree of `claude/sync5` at HEAD bc3e74e86, reviewed 2026-12-25. Diff under review: `sync5/fix1/fix.diff`.

## Summary

- F1 is closed and the F2 comments are now true. Production behaviour did not change.
- One new SUBSTANTIVE finding (G1), test-only. The new view snapshot in the fake is never refreshed by `pushVerify`, but Rust's `push_verify` replaces the run view. The fake now gives wrong answers after a verify, in both directions.
- The repair is about two lines plus one test. I tried it at load time, outside the tree, and 580 tests stayed green.
- This is the second substantive Gate 2 reject in a row. The advisor escalation (three) is not triggered.

## Findings

### G1. SUBSTANTIVE, fix-in-this-PR. The fake's run view is stale after `pushVerify`

- **Classification:** defect (in the test double). **Plan-level:** no.
- **Contract:** the fake answers as Rust does (round 1 item 6, taken in the dispositions; the new describe "the fake answers as Rust where a later row rests on it"). PR 2's tests rest on it.
- **Rust:** `run_verify_with` (`src-tauri/src/sync_folder/push.rs`, about lines 1640-1643) calls `run.adopt(view, now_ms())` with the view that `verify_run` just built. It does this on a pass and on a failure. It is the only site besides `run_view` (`view.rs:1050`) that replaces the run view.
- **Fake:** only `view()` assigns `viewRoots` and `viewIndexNewer` (`syncNativeFake.ts:820-821`). `pushVerify` (about lines 1744-1763) assigns neither. `viewNewer`, `pullBegin`, `pushViewOf` and `recover` read the old snapshot, so a root published in this session is not in it.
- **Reachable state:** one session: `view`, `pushBegin(a)`, `pushPrepare`, `pushPublishRoot(a)`, `pushVerify`, then another begin or `recover`.
- **Expected (Rust, read) and actual (fake, executed):**

| Call | Rust | Fake |
|---|---|---|
| after advance, `pushBegin(b)` | accepted: `a` is the base and the single tip in the verify view | `not-fast-forward` |
| after verify, `pullBegin` without `over` over the pending push `a` | `order` (root in view, not failed) | `ok {"packs":0}` |
| after verify, `recover` | `present` | `absent` |

  - By reading, the same gap hides a newer root or index that arrived before the verify: Rust answers `newer` at the next begin, the fake goes on.
- **New in this round:** before the fix the fake read the live roots and answered all three rows as Rust does. Row 2 is a new leniency. Rows 1 and 3 are new false refusals.
- **Why nothing caught it:** the decision states load the roots before the fake's `view()`, so no vector publishes and then judges in one session.
- **Affected scope:** tests only. No production code.
- **Closure condition:**
  1. `pushVerify` refreshes the snapshot (roots and newer index) once its own phase check has passed, on the pass path and on the `verify-failed` path.
  2. A fake test that publishes, verifies and then judges in the same session, red by assertion without item 1. Row 2 (`order`) or row 1 (second push accepted) is enough.

## Answers to the questions

**1. F1 and F2.** F1 meets all three parts of its closure condition.
- The committed id is now `o`, in the committing body and in the opaque choice.
- `consume_ts_s5` runs every `pullBegin` body through `parse_pull_begin` and every `pullCommitting` body through `parse_committing`, which the commands call.
- Both red cases are `should_panic` on the consumer's own assert message, and they passed (executed).

F2: all five comments, and the extra interface doc, match the code. I checked `run_base_read` against the summary it builds, and `run_pull_advance` against `advance_pull` and `superseding_of`.

**2. Production behaviour.** Unchanged (read).
- `parse_pull_begin`: serde, snapId, `over`, `held`, in that order, each `bad-request`.
- `parse_committing`: serde, then `baseState`, lineage, `supersedes`, `omittedList`. `unwrap_or_default` on the borrowed slice gives the same empty list as before.
- Both callers run `checkpoint` first and parse before any record load, write or delete.
- The two `#[cfg(test)]` items have no non-test caller. The only other `.begin(` in `push.rs` is the log's own method. I did not compile a non-test build.

**3. The seven fake items against Rust.**
- Items 1, 2, 3, 4 and 7 match the Rust source (`pending_packs`, `run_repair_begin` with `stop_newer`, `ViewData::newer`, `Id26::parse`, `parse_push_begin`).
- Item 5 matches: Rust keeps `seen` only in a parsed record, and a new session over a damaged one starts empty.
- Item 6 is incomplete: G1.
- For item 2, `repairBegin` no longer creating a record is what Rust does.
- The two added `view()` calls in the older test follow from the snapshot and hide nothing.

**4. DS49 to DS58.** The expected answers come from the real commands: `s5_run` calls the `run_*` functions, and `s5_case` records their answers. The producer test regenerated the committed section and passed (executed). The 27 earlier cases are identical; 10 are added. Only `rust.s5` and `ts.s5` differ from the snapshot before the fix (executed).

Mutants I ran, each applied at load time (no file edited). Baseline: 323 passed over syncVectors, baseRecord and syncNativePull.

| Mutant | Red in | Kind of failure |
|---|---|---|
| x_stopstale | DS53; "a session without a run view..." | AssertionError |
| f_pull_overview | DS53 | AssertionError |
| f_adv_shape | DS54 | AssertionError |
| f_held_cap | DS58 | AssertionError |
| f_choice_order | DS55, DS56 | AssertionError |
| s_push_ff_needs | DS52, both-classifiers test | AssertionError |
| s_pull_over_root | DS50, DS51, both-classifiers test | AssertionError |

P1 and P2 are reasoned, not run, and I agree with both.
- P1: a stage removed before the failing `.json` write changes `bytes_and_stages`. The same helper already kills ms4a.
- P2: the mutant's `[]` makes `pending.supersedes` present, which `is_none()` rejects.

Both new or changed rows pass unmutated.

**5. Outside the listed items.** Nothing. By modification time, only the 10 files of `fix.diff` changed after the round 1 report among the 21 changed files. `git diff HEAD --check` is clean.

## Rebuttals

The previous round carried no rebuttals.

## Maintainer questions

None. No `new-risk` hold.

## Evidence

**Executed**

| Check | Result |
|---|---|
| `alib-16a1be278432d1bf.exe` (built 03:11, after the last Rust source change at 02:48), `s5n_` | 39 passed |
| Same, `tests_vectors::s2_vec` | 6 passed |
| Same, `tests_pull::s4` | 69 passed |
| Vitest, 3 files, no mutant | 323 passed |
| Vitest, 7 mutants | all red, table above |
| Scratch probe of G1 | the "Fake" column above |
| Candidate G1 repair applied at load time: syncVectors, baseRecord, syncNativePull | 323 passed |
| Same repair: syncPush, syncPushRows, syncRecovery, syncPullRows, syncView | 257 passed |
| `git status --short` | 31 entries, as at the start |

**Read:** `fix.diff`, the Rust sources behind the seven fake items, and the fake's matching methods.

**Not run:** cargo, `pnpm check`, any build, the full `sync_folder` filter, Rust mutants.

**Not raised, settled by the dispositions:** C8 (`pullDrop` and `pendingOids`, the `pullLanded` consumer check, `stop_writes` after `newer`).

## Artifacts

All mine, under `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-g2p1b`: `vitest.probe.config.mjs`, `view.probe.test.ts`, `out.json`, `mut.config.mjs`, `*.log`, `.vite*\`. I changed no repository file.
