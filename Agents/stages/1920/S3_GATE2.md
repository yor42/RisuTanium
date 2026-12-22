[REJECT]

# Gate 2, #2591 (#1920 S3: Android SAF folder writes and undo), round 1

Reviewer: opus-reviewer, fresh context, read-only in the repository. Dispatch `[workflow-dispatch:saf3-g2-1]`.
Contracts under review: durability-commit-order (pre-image copy, pending entry, "wt" open, write, sync, verify, journal settle; Rule W) and persisted-read-write-gc (undo journal copies and pending entries, caps over non-pending entries, post-settle caps AM-2, boot resolution; no persisted format change).

## Summary

The durability and journal core holds against the plan. I checked the following by reading the source and running tests and mutants:
- Rule W is enforced by type.
- Panics and join errors settle as `outcome-unknown`.
- The hold is taken before `spawn_blocking`, moved into the blocking closure and counted per mutating verb.
- The boot pass skips resolution while writes are outstanding.
- `{ bodyBase64 }` is decoded before the size check and the fingerprint.
- The move rollback is correct.
- The caps change and the AM-2 ordering are correct.
- The desktop write path is semantically unchanged.

Three findings block, none of them in the commit order itself:
1. The E5 case-only move text never fires on a real phone. The gate relies on a destination answer (`not-exact`) that the SAF read path does not produce. The test passes only because the TS fake models a Windows-like volume.
2. T-S3-P10 omits two plan-required legs, including the advisor's A8 recovery leg. The hand-back claims P10 is covered.
3. The stray-directory mapping in `AndroidTreeIo::write_create_dir` has no test at that layer. My mutant RX5, which accepts a stray as `Ok`, survives the whole `saf_tree` suite.

## Findings

### 1. SUBSTANTIVE: the case-only move text (E5) is unreachable on Android; T-S3-P12 runs a path the native side never produces

- Classification: defect (with a test that misrepresents native behavior).
- Follow-up class: fix-in-this-PR.
- Plan-level: yes. The plan premise in S3_PLAN.md S3b item 8 ("a move whose destination hash answers `not-exact`") and the T-S3-P12 row ("destination `not-exact`") are wrong for `saf:`.
- Governing contract: plan S3b item 8 / E5 (Gate 1 finding G1 E5, marked ADDRESSED by S3b 8 and T-S3-P12).
- Input/state: phone folder (`saf:` canon) containing `a.txt`; the model calls `folder_move { from: 'a.txt', to: 'A.txt' }`.
- Expected: the gate answers FOLDER_CASE_ONLY_RENAME_TEXT before any approval card.
- Observed (reasoned from source, not executed on a device):
  - The gate's destination probe is `backend.hash(at, to)` (`src/ts/process/mcp/folder/folderGate.ts`, the `op === 'move'` block).
  - On Android, `folder_hash` runs `walk::hash_fenced(..., Policy::host().fold /* false */ ...)` (`src-tauri/src/folder_fs/commands.rs`, `folder_hash`). That resolves the leaf through `Session::probe`, which calls `SafFolderFs::lstat_at`.
  - `lstat_at` matches listing names exactly (`entries.iter().find(|entry| entry.name == name)` in `src-tauri/src/saf_tree/folder_fs.rs`) and otherwise answers NotFound. The existing row `saf_folder_fs_reuses_walk_floor_exact` in `saf_tree/tests_read.rs` asserts exactly this: "a case variant is not a name the listing produced" yields `Code::NotFound`.
  - So the destination answers `not-found`, the `caseOnly` branch never runs, and the user is shown an approval card for a move that cannot succeed.
  - After approval, native `move_op` reaches `make_dirs`, then `folded_clash` (`saf_tree/folder_write.rs`), which lists `a.txt` and answers `Code::NotExact` with zero tree writes.
  - The executed refusal is worded by `folderSharedCodeContent` (`folderApproval.ts`): `not-exact` becomes FOLDER_NO_EXACT_FILE_TEXT, "No file with exactly that name. Names are exact; list the folder to see them." That text is misleading for a file the model can see.
- Why the test passes: T-S3-P12 (`src/ts/process/mcp/tests/toolGateFolderWrite.test.ts`) uses `phoneRig({ insensitive: true })`. `FolderWriteFake` documents `insensitive` as "another spelling of an existing name is `not-exact`" (`folder/tests/folderWriteFake.ts`, `at()`). That models a Windows volume, not the SAF exact-listing read path. The test name ("refused with its own text on a phone") claims a phone behavior that only the fake produces.
- Scope: no data loss and no journal effect. The refusal is pre-phase, with zero writes, and the entry is removed. The costs are a misleading model answer, a wasted user approval, and a Gate 1 item recorded as ADDRESSED that is not.
- The same class is wider, and I list it for information only (not part of the closure): a create or move whose destination differs only by case from another existing file in that directory also passes the phone gate as `not-found` and is refused natively as `not-exact` after approval.
- Closure condition:
  - On a `saf:` canon the gate detects the case-only move itself, before the destination hash: same directory, `to !== rel`, `to.toLowerCase() === rel.toLowerCase()`. The source exists by then (it was hashed just before), so native would always refuse.
  - Alternatively, the gate treats an executed `not-exact` for that shape as the case-only text. The pre-approval check is preferable because it avoids a doomed card.
  - T-S3-P12 runs on a fake configured like the SAF read path (case variant hashes `not-found`), for example a phone rig without `insensitive`. It asserts the case-only text and `h.asked` of length 0.
  - The desktop CG leg stays as is.

### 2. SUBSTANTIVE: T-S3-P10 omits the plan's "each op's undo on saf:" leg and the A8 recovery leg; the hand-back overclaims

- Classification: verification-gap.
- Follow-up class: fix-in-this-PR.
- Plan-level: no. The plan row is right; the implementation omitted it. Rows: S3_PLAN.md required-test row T-S3-P10, plan section A8 ("T-S3-P10 legs for an unverified undo restore"), and the advisor's A8 in S3_ADVISOR.md ("Demonstrate the recovery path, not only the forward path").
- Governing contract: durability of Undo's own in-place write. Undo's restore is itself a provider "wt" write. A restore answering `verified:false` leaves the file in an unverified state, and the plan promises the panel's Undo sequence can return either version byte-exact.
- Input/state: a journaled replace on a `saf:` canon; the Undo restore answers `verified:false`.
- Expected (plan row): (a) each op's undo (create, replace, move, delete) runs through the fake backend on a `saf:` canon; (b) the unverified restore stops with `unknown`; (c) A8: after that stop, the Undo sequence the panel offers returns the model's version, then the pre version, each byte-exact, with the coder recording the sequence the engine offers.
- Observed: `folderUndoSaf.test.ts` has one P10 test, "an undo restore answered verified:false stops with unknown after its entry is settled". It covers (b) only.
  - Leg (a) exists only for replace, through T-S3-P15.
  - Leg (c) does not exist.
  - IMPL_S3b.md lists P10 among the tests it wrote without naming the dropped legs.
  - No amendment (AM-1..AM-4) or orchestrator disposition removes these legs. AM-3 dropped only the T-S3-P6 panel render leg.
- Failure scenario left unproven: after an unverified restore, the engine might offer no follow-up step, the wrong entry, or a restore-anyway that does not land byte-exact. Nothing in the suite would notice. This is the recovery path the advisor made a condition of proceeding.
- Closure condition: add the missing legs to `folderUndoSaf.test.ts` with the fake on a `saf:` canon:
  - the undo of create, move and delete;
  - the A8 sequence after an unverified restore stop, asserting both byte-exact versions and the recorded order of offered steps.
  - Correct the hand-back checklist row.

### 3. SUBSTANTIVE: the stray-directory mapping in `AndroidTreeIo::write_create_dir` is untested; mutant RX5 survives

- Classification: verification-gap.
- Follow-up class: fix-in-this-PR.
- Plan-level: no. Plan S3a.2 specifies "another valid leaf is a stray directory, answered `Exists` and left alone". Required-test row T-S3-R4 ("dir stray -> `not-exact`, 0 deleteFile, 0 createFile") was satisfied only at the `FakeTree` layer.
- Governing contract: the create-with-missing-parents step order (MC-14131, S3-I rows P1-P4). A stray directory is a definite `not-exact` and is never deleted.
- Input/state: the provider answers `createDir(parent, "nd")` with a document whose leaf is another name, for example `nd (1)` (the FakeProvider's `unique`, or a provider's NFC variant under AM-1).
- Expected: `create_dir_exact` answers `Err(TreeErr::Exists)`, then `dir_code` gives `not-exact`, with no delete and no create.
- Observed: `t_s3_r4_a_stray_directory_is_not_exact_and_nothing_is_deleted` injects `TreeErr::Exists` into `FakeTree` (`fail_next("create_dir_exact", TreeErr::Exists)`). It tests `folder_write`'s handling of the error, not `AndroidTreeIo`'s production of it.
  - The only host row that drives `AndroidTreeIo::create_dir_exact` is `t_s3_r10_every_mutating_verb_is_counted_and_a_read_is_not`, and that one times out on a gate.
  - No `cfg(unix)` row exercises a stray `createDir`.
  - Mutant RX5 replaced `Some(_) => Err(TreeErr::Exists),` with `Some(_) => Ok(()),` in `write_create_dir` (`saf_tree/tree_write.rs`). It SURVIVED: `cargo test --lib saf_tree` reported 171 passed, 0 failed.
- Failure scenario if it regresses (reasoned): `make_dirs` continues with the requested path, and the later `create_exact` targets a parent that does not exist under its requested name. The step then answers a different code, or `Unknown`, instead of a definite `not-exact`. The stray is reported as success at the directory level.
- Closure condition:
  - Add a host row through `provider_tree` and `FakeProvider` (the R10 rig already does this on Windows): the provider holds `nd`, and `tree.create_dir_exact(&root, "nd")` answers `Err(TreeErr::Exists)`, with both directories present and `deleteFile` never called.
  - Add an exact-leaf `Ok` leg.
  - RX5 is then killed.

## Rebuttals from the previous round

None. This is the first Gate 2 round.

## Maintainer questions

None.

## Non-blocking improvements

- EDITORIAL: `runAction` calls `await capsLink()` before `inFlight.delete`, and no row pins that order. My mutant MX1b, which swaps the two in `runAction`, survived. It is likely near-equivalent, because the reversed step stays protected through `reversesRemaining`. The `writeHeld` swap (MX1) is killed by folderUndoJournal (d). Optional: one row in which an undo settles at the cap while a second root's entry is in flight.
- EDITORIAL: M116 is equivalent in observable output, as MUT_S3b says; no action.
- EDITORIAL (owed, not findings): the following are owed to CI or the device, not to this host: Kotlin `SafTreePolicyTest` (3 new tests, T-S3-K1), the `cfg(unix)` provider rows such as `t_s3_r10_an_open_write_is_counted`, the `cfg(android)` command branches (M99b; I confirmed by reading that all four pass `WRITE_RECORD.clone()`), and the D-rows and Tab S9 smoke (MC-15037).
- Accepted residual, as disclosed in the plan's Risks (S3P21): the command hold is taken when the async command future first polls. A `folder_writes_outstanding` sync query that lands before that poll reads 0. This is not a finding.

## Verification of the checklist and claims (positive results)

- Rule W (S3-I1):
  - `Proven(Code)` has a private field and is built only by the exhaustive `classify(TreeErr)`, in which `Unknown` becomes `VerbFail::Unknown`.
  - `checked_write` downgrades `Written{verified}` when `gone()` or the recheck fails.
  - `Applied` and `Unchanged` are final.
  - The move rollback runs only when the move crossed directories. A rollback `Ok` gives `Unchanged(proven)`, an `Err` gives `Unknown`, and a step `Unknown` gives `Unknown` with no rollback.
  - Mutants: RX1 (no rollback when crossed) was KILLED by `t_s3_r5_step_two_answers_and_the_rollback_only_after_step_one`, and RX2 (rollback failure answered `Unchanged`) was KILLED by the same test. RX7 (`flushed` always true) was KILLED by `t_s3_r2_failures_after_the_open_are_unverified_never_a_code`.
- Panic and join path: `UnwindGuard` and the join error settle as `outcome-unknown`. The `Cargo.toml` comment forbids `panic=abort`.
- Outstanding (S3-I12):
  - `OUTSTANDING.enter()` is the first statement of each write command, and the `Held` value moves into the blocking closure.
  - `Link::call_mut` takes the hold before `bounded_with` and drops it after transport, decode and send.
  - Six mutating verbs use `call_mut`; the selftest delete uses `call`.
  - `folder_writes_outstanding` is registered on all platforms.
  - On the page, `writesOutstanding()` is true unless the reply is integer 0, and a rejection counts as true. The `resolveHeld` guard applies at boot through `withFolderLock`.
- Android body: `decode_write_body` accepts exactly `{ bodyBase64 }` through `chunked_io::decode_chunk` (base64 0.21.7 STANDARD, checked against `Cargo.lock`) and checks the 8 MiB cap before the size check and the fingerprint. The Tauri 2.12.7 Android IPC uses postMessage with a JSON body (`ipc-protocol.js` `canUseCustomProtocol`, `protocol.rs` `InvokeBody::Json`), which confirms premise S3P28.
- Persisted read/write/GC:
  - `selectCaps` counts and evicts `done` entries only, so pending entries are neither counted nor evicted (MC-15032/15035).
  - `capsLink` uses `protectedNow()` and never rejects.
  - AM-2: `await capsLink()` runs after `doneLink` and before `inFlight.delete` in `writeHeld` and in `runAction`. MX1 and MX1c were killed; see above for MX1b.
  - The amended rows folderUndoJournal (c)/(e), the folderUndoPlan caps row and advertisedFor T-S3-P1 follow MC-15035 and MC-15034.
  - No persisted format change: the index and copy shapes are unchanged, and `root-revoked` is a refusal reason only.
- Desktop parity: `Written` is never constructed off Android. `settle_with` maps `Code` as `settle` did. The desktop write commands only gain the hold argument.
- Floors: `write_floor` and `git_segment` use `fold_key`, so case variants do not bypass them on Android, where `fold = false`.
- Regression reproducers on base (scratch copy with `folderUndo.ts`, `folderBackend.ts` and `folderUndoPlan.ts` taken from `7b9454ab6`): each of the following failed by assertion on the intended defect: P9, P14 x2, P5, P5b, P6 and P13 base/(iii)/(iv). The RR claims are CONFIRMED. P2, P3, P10 and the backend P13 row fail on base as new features. The P15 fake-refusal row fails on base only through an import artifact of the rig.
- Strings: the 4 new `en.ts` keys match the final wording, and all 7 non-English locales carry them. `localeParity.test.ts` passes.

## Evidence and results

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\saf3`, branch `claude/saf3`, HEAD `7b9454ab654022f8c3516bb814c2d743f240f135`.
- The diff is uncommitted: 55 files, +2899/-105.
- `git diff` sha256 prefix is `bab9c6758c75ae3f`, identical to `S3_DIFF.patch`.
- The untracked files are `Agents/mc/saf3.md` and `Agents/stages/1920/S3_*.md`, documents only.
- Host: Windows 11, so the `cfg(unix)` and `cfg(android)` rows were not run.

Commands run:
- `cargo test --lib saf_tree` in the worktree with CARGO_TARGET_DIR at `...\saf3\target`: 171 passed, 0 failed.
- `cargo test --lib folder_fs` (same setup): 345 passed, 0 failed.
- vitest from the worktree, using `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run` over `src/ts/process/mcp/folder/`, advertisedFor, toolGateFolderWrite/Grant/Tier/Delete, `src/lib/Others/tests/` and `src/lang/`: 54 files, 1705 tests passed.
- svelte-check (8 GB heap): 12288 files, 0 errors, 9 warnings (pre-existing).
- Base reproducers: scratch `g2/basets`, results above.
- TS mutants in scratch `g2/basets`, each restored and cmp-verified afterwards:
  - MX1 KILLED.
  - MX1b SURVIVED.
  - MX1c KILLED by folderUndoChain (a), (b), (d).
- Rust mutants in scratch `g2/rs/src-tauri` with the gen test fixtures copied in; each restored and cmp-verified identical to the worktree:
  - base: 171 passed.
  - RX1, RX2, RX7: KILLED.
  - RX5: SURVIVED.
  - A first batch (`rsmut.txt`) produced only compile errors from missing fixtures and is void.

Execution versus reasoning:
- Finding 1 is reasoned from source plus the existing executed row in `tests_read.rs`. It was not executed on a device.
- Finding 2 is a source inspection of the test file against the plan row.
- Finding 3 is executed (RX5).

## Artifacts

All under `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf3\g2\` (scratch, outside the repository):
- Logs: `cargo-saf_tree.txt`, `cargo-folder_fs.txt`, `vitest.txt`, `check.txt`, `red-base.txt`.
- `basets\`: base-reproducer and TS-mutant scratch copy.
- `folderUndo.cur.ts`.
- `rs\`: Rust scratch copy, with the gen test resources added.
- `rsmut.js`: mutant applier.
- Rust mutant runs: `rsmut.txt` and `rsmut-RX*.txt` (void first batch), `rsmut2.txt`, `rsmut2-base.txt` and `rsmut2-RX1.txt`, `rsmut2-RX2.txt`, `rsmut2-RX5.txt`, `rsmut2-RX7.txt`.
- `RX*.bak`: pre-mutant copies.

No repository file was written. No git index operation was run (`--no-optional-locks` reads only). No secrets were read.
