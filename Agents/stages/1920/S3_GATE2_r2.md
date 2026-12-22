[EDITORIAL]

# Gate 2, #2591 (#1920 S3: Android SAF folder writes and undo), round 2

Reviewer: opus-reviewer, fresh context, read-only in the repository. Dispatch `[workflow-dispatch:saf3-g2-2]`.
Contracts: durability-commit-order and persisted-read-write-gc (unchanged by the remediation; round 1's positive verification of the core is reused, see Evidence).

## Summary

All three round-1 blockers are closed. I checked each closure condition against the source and by running it:
- AM-5: the gate now detects a case-only move on a `saf:` root before the destination hash. The desktop path is byte-identical to base. T-S3-P12 runs on a phone rig without `insensitive`, and it is red when the gate check is removed and red when the `inPlaceRoot` guard is removed.
- T-S3-P10: the create, move and delete undo legs on `saf:` are present, and so is the A8 recovery leg. I recorded the engine's offered sequence independently with a probe. It matches the fix report's claim and the plan and advisor A8 requirement. I list the one difference in detail below.
- RX5: the new host row is killed on my own scratch copy (171 passed, 1 failed, at the `Err(TreeErr::Exists)` assertion).

The remediation adds nothing outside four files. One EDITORIAL finding remains: a test comment misstates the offered list, and the fix report's A8 narrative omits one offered entry. It does not block.

## Findings

### 1. EDITORIAL: the A8 test comment and the fix report's A8 narrative misstate what the engine offers

- Where: `src/ts/process/mcp/folder/tests/folderUndoSaf.test.ts`, the T-S3-P10 (A8) test. The comment above the first listing reads "The steps the engine offers now, newest first: the undo's own entry, then the model's write." The assertion right below it pins the opposite for "now": only the undo's own entry is offered. The model's write is listed as `no-live-effect`, so it is not offered.
- Fix report (FIX_G2r1.md, step 3): "Then the model's write is offered (isUndo false)." That is true but incomplete. My probe shows that after the undo's own entry is undone, the engine offers two undoable items, newest first:
  1. a new undo entry (`isUndo: true`), whose reversal also lands `old`;
  2. the model's write (`isUndo: false`).
  The test selects item 2 with `toContainEqual`, so the order at that step is not pinned.
- Behavior is correct, so this is wording only. Fix the comment to describe the sequence as it happens: "now only the undo's own entry; after it is undone, the model's write is offered again". The PR-body checklist row for P10 should carry the corrected sequence. That correction is the round-1 closure item "correct the hand-back checklist row", which so far exists only in FIX_G2r1.md.

## Closure check of round-1 findings

### R1-1 (AM-5, case-only move): CLOSED

- Source (`folderGate.ts`, `previewWrite`, the `op === 'move'` block): `if (inPlaceRoot && to !== undefined && to !== rel && dirPartOf(to) === dirPartOf(rel) && to.toLowerCase() === rel.toLowerCase()) return errorStop(FOLDER_CASE_ONLY_RENAME_TEXT)`.
  - It runs after the source hash and read, so the source exists, and before `backend.hash(at, to)`.
  - The round-1 `caseOnly` keyed on `not-exact` is gone.
  - `git diff 7b9454ab6 -- folderGate.ts` shows that the destination block is otherwise identical to base. With `inPlaceRoot` false, desktop is unchanged.
- Native agreement (reasoned from source): `saf_tree/folder_write.rs` `move_op` calls `resolve_ancestor(&to)`. With `fold=false` an exact `A.txt` is not found, so `missing` is empty, and `make_dirs` then runs `folded_clash(base, "A.txt")`. That lists `a.txt`, sees `listed != name && listed.to_lowercase() == folded`, and answers `Code::NotExact` with zero writes. Native therefore always refuses this shape, and the pre-card refusal is sound. JS `toLowerCase` and Rust `to_lowercase` both use full Unicode lowercase mappings.
- Grants: `inPlaceRoot` is root-only. Folder grants are desktop-only (`folderGrants.test.ts`: "sends nothing off the desktop transport" on android), so a `saf:` grant target does not exist.
- T-S3-P12 now uses `phoneRig()` with no `insensitive`. The `FolderWriteFake.at()` exact branch answers `undefined` for a case variant, as the SAF `lstat_at` exact-listing path does. The test asserts the case-only text and `h.asked` of length 0. A real clash (`b.txt`) answers the destination text with no card. The desktop `insensitive` CG leg is kept.
- Mutants (executed, scratch copy):
  - MG0, gate check disabled (`if (false)`): KILLED at the P12 phone assertion. The received text was the approval-card args `{"from":"a.txt","to":"A.txt"}`, so a card was shown. This is also the red-before-fix for the AM-5 change.
  - MG1, `inPlaceRoot &&` dropped: KILLED at the desktop CG leg (got the case-only text instead of FOLDER_DESTINATION_EXISTS_TEXT).
  - MG2, `dirPartOf` equality dropped: SURVIVED. It is near-equivalent. Without the clause, a cross-directory move whose directory differs only by case (`Sub/a.txt` to `sub/a.txt`) gets the case-only text, and native also refuses that shape (`folded_clash` on the first missing directory gives `not-exact`). This is not a finding.

### R1-2 (T-S3-P10 legs and A8): CLOSED

- New test "the undo of a create, a move and a delete runs through the fake backend on a saf canon":
  - The create undo answers restored 1 and the file is gone.
  - The move undo answers restored 2. The destination is removed and the source returns with `mv`.
  - The delete undo answers restored 1 and `dd` is back.
  - Replace is covered by T-S3-P15. With these, the plan row's "each op's undo through the fake backend on a `saf:` canon" is met.
- New A8 test. The sequence is replace `old` to `new`, then an Undo restore answered `verified:false`. I recorded the offered sequence independently with a probe (`g2r2/a8probe-log.txt`):

| Step | Listing (newest first, `undoable`) | Action | Result | File |
|---|---|---|---|---|
| L0 | model write `yes` | | | `new` |
| P1 | | undo model write, restore answered unverified | `stop {failed, a.md, unknown}`, restored 0 | `old` |
| L1 | undo entry `yes`; model write `no-live-effect` | stepping the model write now | `refused: empty-scope` | |
| P2 | | undo the undo entry | restored 1, stop null | `new` |
| L2 | new undo entry `yes`; first undo entry `no-live-effect`; model write `yes` | | | |
| P3 | | undo the model write | restored 1, stop null | `old` |

  - This matches the fix report's claim: the undo's own entry returns `new`, then the model's write returns `old`.
  - It matches the plan row: "after that stop, the Undo sequence the panel offers returns the model's version and then the pre version, each byte-exact".
  - It matches advisor A8: "a follow-up sequence returns either version byte-exact".
  - The difference: at L2 the newest offered item is a further undo entry, not the model's write. The test does not pin that (Finding 1, and the improvements below).
- Byte-exactness: the test compares `dump().files[...].text`, a `TextDecoder` decode of the fake's bytes. For the 3-byte ASCII payloads `old` and `new` this is equivalent to a byte comparison. The engine's own pre-hash checks gate each restore.
- Torn-restore variant (diagnostic probe only, not in the suite): this is the advisor's UNCERTAINTY item about a conflict with "restore anyway".
  - After the unverified stop I overwrote `a.md` with `ol`, simulating a torn restore. Stepping the undo entry answered `choose` with `conflicts [{a.md, conflict}]` and `restoreAnyway: true`.
  - `executeFolderUndo(ticket, 'restore-anyway')` landed `new`, and the model write's step then landed `old`.
  - So the recovery path also holds when the unverified restore is actually torn.

### R1-3 (RX5, `AndroidTreeIo::write_create_dir` stray): CLOSED

- New row `t_s3_r4_create_dir_exact_answers_exists_for_a_stray_leaf_and_deletes_nothing` (no `cfg` gate, so it runs on the Windows host). It goes through `provider_tree` and `FakeProvider` (Fold::Exact):
  - The provider holds `nd`, and `create_dir_exact(&root, "nd")` answers `Err(TreeErr::Exists)`. Both `nd` and `nd (1)` are directories, and `deleteFile` is called 0 times.
  - On a fresh provider the exact-leaf leg answers `Ok(())`, `nd` is a directory, and `deleteFile` is called 0 times.
- Scratch baseline: 172 passed, 0 failed, and the new row passes.
- RX5 (`Some(_) => Err(TreeErr::Exists),` changed to `Some(_) => Ok(()),` in `write_create_dir`) on my own scratch copy: 171 passed, 1 failed. The failure is the new row, panicking at `tests_folder_write.rs:729` (the `matches!(..., Err(TreeErr::Exists))` assertion). KILLED. The file was restored and `cmp`-identical to the worktree.

## Whole-diff check of the remediation

- `diff S3_DIFF.patch S3_DIFF_r2.patch` has 158 lines. The only hunks are in four files:
  - `tests_folder_write.rs`: +21, the new row.
  - `folderGate.ts`: the AM-5 move, with the round-1 `caseOnly` removed.
  - `folderUndoSaf.test.ts`: the `listFolderUndo` import and the two tests.
  - `toolGateFolderWrite.test.ts`: the P12 rig, the `h.asked` assertion, and `B.txt` changed to `b.txt`, which an exact-name fake needs.
- No application file other than `folderGate.ts` changed. `folderWriteFake.ts` is untouched.
- The live worktree diff (`git diff -- src src-tauri`, sha256 `1339b306...`) is identical to `S3_DIFF_r2.patch`. It was unchanged before and after my runs.
- Line endings: each edited file is internally consistent. The tracked files are all-CRLF in the working copy under autocrlf, against LF blobs. The new `folderUndoSaf.test.ts` is all-LF, as in round 1.
- Nothing in the remediation touches the commit order, the journal, the caps or boot resolution. I reuse round 1's positive verification of those, with the same snapshot base, and those files are unchanged between the two patches.

## Rebuttals from the previous round

None were offered. The fix accepted all three findings. MX1b was not taken; it was optional, and the round-1 judgement of it as near-equivalent stands.

## Maintainer questions

None.

## Non-blocking improvements

- Pin the second listing exactly in the A8 test, for example `toEqual([[true, 'other'], [false, 'model-write']])` over the `undoable === 'yes'` items. The order is then recorded as the plan row asks ("the coder records the exact sequence"). Benefit: an ordering regression at that step would fail. Cost: one line.
- Optionally add the torn-restore leg that my probe ran (overwrite after the unverified stop, then `choose`, then restore-anyway gives `new`, then `old`). It turns the advisor's UNCERTAINTY item into a regression row. Cost: about 12 lines.
- Carried, not findings:
  - Kotlin `SafTreePolicyTest` (T-S3-K1).
  - The `cfg(unix)` provider rows and the `cfg(android)` command branches.
  - The D-rows, including D-19 (c), and the Tab S9 smoke. These are owed to CI and the device, per the accepted limitation.
  - M116 is equivalent.
  - MX1b is optional.
  - The S3P21 first-poll residual is as disclosed.
- Information only, as in round 1: a create or move whose destination differs only by case from another existing file, or from a different-case directory segment, still passes the phone gate as `not-found` and is refused natively as `not-exact` after approval. There is no data effect. Another case: on a case-sensitive provider where both `a.txt` and `A.txt` exist, the gate now answers the case-only text instead of the destination text. Nothing moves either way.

## Evidence and results

Snapshot:
- Worktree `C:\Projects\RisuAI\.claude\worktrees\saf3`, HEAD `7b9454ab654022f8c3516bb814c2d743f240f135`, with the uncommitted diff identical to `S3_DIFF_r2.patch` (sha256 `1339b30621b2cdd3...`).
- The untracked files are documents only (`Agents/mc/saf3.md`, `Agents/stages/1920/S3_*.md`).
- Host: Windows 11, Node v24.19.0, vitest 4.1.12.

Commands, all executed:
- vitest from the worktree: `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run` over `src/ts/process/mcp/folder/`, `toolGateFolderWrite`, `toolGateFolderGrant`, `advertisedFor`, `src/lib/Others/tests/` and `src/lang/`. Result: 52 files and 1612 tests passed, exit 0.
- The same runner over `toolGateFolderTier` and `toolGateFolderDelete`: 2 files and 95 tests passed. Total: 54 files and 1707 tests.
- svelte-check in the worktree (`node --max-old-space-size=8192 C:\Projects\RisuAI\node_modules\svelte-check\bin\svelte-check --tsconfig ./tsconfig.json`): 12288 files, 0 errors, 9 warnings (pre-existing), exit 0.
- `cargo test --locked --lib folder_fs` in the worktree (CARGO_TARGET_DIR `...\saf3\target`): 345 passed, 0 failed.
- `cargo test --locked --lib saf_tree` on scratch `g2r2\ts\src-tauri` (a copy of the worktree `src-tauri`, with the worktree `src` beside it for the fixtures): 172 passed, 0 failed. With RX5: 171 passed, 1 failed (new row), exit 101. Restored and cmp-identical.
- Gate mutants MG0, MG1 and MG2 on scratch `g2r2\ts` over `toolGateFolderWrite` and `toolGateFolderGrant` (100 tests): MG0 and MG1 KILLED, MG2 SURVIVED (near-equivalent). Restored and cmp-identical to the worktree.
- A8 probe: scratch `g2r2\ts\src\ts\process\mcp\folder\tests\a8probe.test.ts`, 2 tests passed. The log is `g2r2\a8probe-log.txt`.

Execution versus reasoning:
- Executed: the R1-1 test and mutants, the R1-2 sequence and the torn variant, and the R1-3 mutant.
- Reasoned from source: native agreement of `move_op` and `folded_clash` (not run on a device), and the desktop identity (by diff).

## Artifacts

All are scratch under `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf3\g2r2\`, outside the repository:
- `interdiff.txt`
- `vitest-wt.txt`, `vitest-wt2.txt`, `check.txt`
- `rs-base.txt`, `rs-RX5.txt`, `rs-wt-folder_fs.txt` (the void first attempt on `rs\` lacked `../src` fixtures and was superseded)
- `runrs.sh`, `runrs2.sh`, `RX5.bak`
- `gmut.js`, `gmut-MG0.txt`, `gmut-MG1.txt`, `gmut-MG2.txt`, `folderGate.bak`
- `a8probe.txt`, `a8probe-log.txt`
- Scratch trees `ts\` (src, configs, `src-tauri` copy, probe test) and `rs\`

The shared target dir `...\saf3\target` was reused.

No repository file was written and no git index operation was run (only `--no-optional-locks` reads). Running cargo in the worktree used `--locked` with an external target dir. No secrets were read.
