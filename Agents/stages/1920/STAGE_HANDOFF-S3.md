# #1920 stage handoff: S3 writes and undo on Android (#2591), with the S4 closeout (#2592)

Date: 2026-12-22. Branch `claude/saf3`, base `7b9454ab6`. PR: the PR that adds this file (`Refs #1920`, `Closes #2591`; #2592 stays open until D-13 runs, MC-15033).

## Completed

- Android SAF folder writes: write, edit, move, delete and create-directory over the S1b `TreeIo` write half. Overwrite is pre-image copy, `"wt"` open, then verify (MC-13151).
- The page undo journal is reused for `saf:` roots. That includes the pending entry made durable before the native call, the boot-time resolution and the per-op and per-reply Undo.
- Caps: pending entries are never evicted and do not count toward the caps (MC-15032, MC-15035). The 30-day trim stays.
- Disclosure of the non-atomic overwrite.
  - The approval card shows an in-place line.
  - The "Allow file changes for this reply" tier carries the phone note (MC-15034).
  - An in-place overwrite whose copy can't be kept shows "No undo" (MC-15030).
- Undo while folder access is removed is refused with the access-removed text (MC-15031).
- Four new `en.ts` keys, with all 7 locales (localeParity 7/7).
- Plan: `S3_PLAN.md` (designer r4 plus the Gate 1 r3 editorial dispositions, the final wording and the implementation amendments AM-1..AM-5).
- Decisions: `Agents/mc/saf3.md`, MC-15030..MC-15037, all `Kind: product ruling`. MC-15038 and MC-15039 are unused.

## Architectural decisions (detail in S3_PLAN.md)

- **Rule W (S3-I1).** After a file-mutating verb returns Ok, the answer is success or `Written{verified:false}`. After `Unknown`, it is `outcome-unknown`. The types (Settled/Proven/Written) rule out a definite failure code after a mutation, and a panic in the body answers `outcome-unknown`.
- **Outstanding-mutation count (S3-I12).**
  - A native count of write bodies and mutating Kotlin calls still on the worker. It is an injectable `Outstanding` held by `Link`.
  - `Held` is taken before `spawn_blocking` and passed by value.
  - The `folder_writes_outstanding` command exposes it.
  - Boot resolution (`resolveHeld`) skips while the count is non-zero or the query fails.
- **Body transport (S3-I13).** On Android the page sends the `folder_write` body as `{ bodyBase64 }`, with `FOLDER_WRITE_BODY_FIELD` equal to Rust `WRITE_BODY_FIELD`. `chunked_io::decode_chunk` decodes it before the size check and the fingerprint. Desktop rows are byte-identical.
- **`create_dir_exact`** is a new TreeIo verb, with Kotlin `createDir`. A provider-renamed directory ("stray") answers `Exists`, which maps to `not-exact`. The app never deletes a directory (I-7).
- **AM-1.** The case-only precheck uses `to_lowercase` only, with no NFC dependency. `Cargo.lock` is unchanged.
- **AM-2.** `capsLink` also runs after `doneLink` in `writeHeld` and `runAction`, awaited before `inFlight.delete`.
- **AM-5.** A case-only move is detected in the gate on a `saf:` canon before the destination hash.

## Notes for #410 (SyncSink on Android)

- The plugin runs a single FIFO worker (S3-I11). A sink that shares `Link` shares that queue and the outstanding count.
- The app never removes a stray directory (I-7). A sink must not assume `create_dir_exact` cleans up after itself.
- `tree_err_code` is read-side only. Write verbs report through `WriteFail` and the settle wrappers.
- Android `folder_write` bodies go base64 (S3-I13). A sink sending bytes through the same command pays the 4/3 string cost.
- LO-3 from `PLAN.md` still stands: a `use:"sync"` row on the same tree as a `use:"folder"` row breaks the store's unique-key rule.

## Changed files

- Rust: `src-tauri/src/folder_fs/{outstanding.rs (new), commands.rs, mod.rs, write.rs, write_record.rs, write_tests.rs}`, `src-tauri/src/saf_tree/{folder_write.rs (new), measure_hold.rs (new, measure feature), tests_folder_write.rs (new), fake.rs, fake_provider.rs, folder_fs.rs, mod.rs, plugin.rs, tests_read.rs, tree_io.rs, tree_write.rs, wire.rs}`, `src-tauri/src/lib.rs`.
- Kotlin: `SafTreeOps.kt`, `SafTreePlugin.kt`, `SafTreePolicy.kt`, `SafTreePolicyTest.kt` (3 new tests).
- TS/Svelte:
  - `src/ts/process/mcp/folder/{folderApproval,folderBackend,folderDiff,folderGate,folderUndo,folderUndoPlan,folderUndoUi}.ts`
  - `src/ts/process/mcp/folderclient.ts`, `src/ts/process/utility/advertisedFor.ts`, `src/ts/alert.ts`
  - `src/lib/Others/ToolApprovalPrompt.svelte`
- Strings: `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`.
- Tests: `folderUndoSaf.test.ts` (new), `ToolApprovalPromptSaf.svelte.test.ts` (new), and amended folder, gate and advertisedFor tests. Amended rows: the caps rows (c) and (e) per MC-15035, and `inPlaceRoot: false` in the tier test.
- Records: `Agents/mc/saf3.md`, `Agents/stages/1920/S3_{PLAN,ADVISOR,GATE1,GATE1_r2,GATE1_r3,GATE2,GATE2_r2}.md`, this file.

## Gates

- **Gate 1** (opus-reviewer, critical durability/commit-order and persisted read/write contracts):
  - r1 [REJECT] F1-F5.
  - Senior-advisor challenge: "proceed with amendments" A1-A10.
  - r2 [REJECT] G2-F1 (number-array IPC body) and G2-F2 (global counter races).
  - r3 [EDITORIAL] N1-N4, all applied.
- **Gate 2** (fresh opus-reviewer):
  - r1 [REJECT] on 3 findings: the AM-5 case-only move, the P10 undo legs, and the RX5 stray-directory test. All three were fixed.
  - r2 [EDITORIAL]: all closed. Its one wording item (the A8 test comment) is applied.

## Test results (local, worktree, uncommitted snapshot before the commit)

- `cargo test --lib saf_tree`: 172 pass (184 with `--features measure`). `cargo test --lib folder_fs`: 345 pass.
- `cargo check --all-targets --locked`: pass. `cargo check --lib --target aarch64-linux-android --locked`: pass, with and without measure.
- Vitest after the Gate 2 fix: 26 files, 1,084 pass. Earlier wider run: 33 files, 1,298 pass. localeParity 7/7.
- svelte-check: 0 errors, 9 warnings (pre-existing).
- Red before green:
  - Rust is compile-red at base, plus a behavioural red with stubs (22 fail).
  - TS red was recorded per file.
- Mutants:
  - Rust: 20 ids. M96b and M96e were test gaps, fixed with two rows. RX5 was added at Gate 2 and is killed. M99b (cfg android) is owed.
  - TS: 22 of 24 killed. M106b was a gap, fixed with T-S3-P5b. M116 is equivalent.

## Unresolved and owed

- **Kotlin:** not compiled locally. CI's `:app:testUniversalDebugUnitTest` is the first compile and run.
- **cfg rows:** the cfg(unix) and cfg(android) rows run on CI or device. M99b is owed.
- **Device rows (Note 9, lease plus adbg guard, synthetic data, picker via `pick --confirm folder --folder`, MC-14262):**
  - D-23 probe first, then D-15..D-22. All are owed.
  - They need a measure APK.
- **D-13** (second-phone `.rtb` restore): owed. #2592 stays open until it runs (MC-15033).
- **Tab S9 smoke TS-1..TS-3** (MC-15037): owed, after the Note 9 rows pass. Use its own test folder and synthetic data, and never list user folders. The Fold 7 is never touched.
- **S4 docs:** `docs/wiki/Hybrid-Folder-Tools.md`, plus `Utility-Mode.md` and `Settings-Backup-and-Files.md` if needed. Write them only from rows actually run (doc-writer, then doc-verifier).
- **Disclosed residuals:**
  - E4: a cross-directory move answers `changed` when `<to dir>/<old name>` exists.
  - S3-I12: premise S3P21 is unobserved and inferred.
  - The `wt` permission-before-truncate order is recalled from AOSP, not observed.
- **LO-1:** the follow-up issue for other document providers and externalstorage roots (MC-13152) is filed with this PR.
- **Not taken:** optional MX1b (the `runAction` caps/inFlight order).

## Next stage

1. Build a measure APK in a leased build slot.
2. Lease a Note 9. Run D-23, then D-15..D-22, through device-runner or device-tester subagents. The maintainer taps the picker only if needed (#2683 guard gap).
3. Run D-13 on two Note 9s when phone 2 is available, then TS-1..TS-3 on the Tab S9.
4. Write the S4 docs from the rows run. Then close #2592, by its own PR or a follow-up commit on this branch before merge.
