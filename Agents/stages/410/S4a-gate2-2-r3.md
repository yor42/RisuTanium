[EDITORIAL]

# S4a-2 Gate 2, round 3 (opus-reviewer): the TS pull, steps 1 to 3 (#2583, #410 S4a)

## Summary

- Snapshot reviewed: worktree /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD 3efe3952e (S4a-1, Gate 2 passed). The change is the uncommitted S4a-2 diff limited to src/** and src-tauri/**:
  - 10 tracked files, `git diff --shortstat -- src src-tauri`: +269 / -73 (the same as rounds 1 and 2);
  - 7 untracked files, 4,696 lines.
  - Since round 2, three source files changed: pullTree.ts, syncPull.ts and tests/syncPullRows.test.ts (cmp against the round-2 mirror). Diff: fix-r2.diff. Every other file under src and src-tauri is byte-identical to what round 2 reviewed. The plan gained an appended amendments section.
  - A sha256 manifest of the 7,932 files under src and src-tauri/src was identical before my first run and after my last. `git status --short` was unchanged (26 lines).
- Plan: PLAN-S4a.md r10 (Gate 1 passed) plus the appended "S4a-2 implementation amendments recorded at Gate 2". Rulings MC-15340 to MC-15348, all Kind: product ruling. No scope cut is cited.
- Round-2 findings: N1 CLOSED, E1 CLOSED, E2 CLOSED (closure table below).
- Verdict [EDITORIAL]: no SUBSTANTIVE finding and one EDITORIAL finding, R3-E1. The N1 fix made the MA110 kill claimed for S4a-BIGPARENT stale. MA110 now survives, because the new type rule refuses the same input.
- Required runs, all executed on this snapshot:
  - vitest over src/ts/drive/sync, the store2 rtb suites and the frame suites: 33 files, 1,057 passed, 9 skipped, exit 0;
  - S4-RESTORE guards: 119 passed with a localStorage file. The plain run fails 51 from the host's missing localStorage, as in rounds 1 and 2;
  - `cargo test --lib --locked sync_folder`: 369 passed, 1 ignored, the three `should_panic` consumer rows included;
  - `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: 0 errors, 9 warnings.
- Reproducer: the round-2 pullTree.ts and syncPull.ts, run under the current tests, fail all 4 S4a-LEAFTYPE rows with "Expected a stop, got prepared" (128 passed). All 4 pass on this snapshot.
- Mutants on a scratch mirror, 7 of mine. 6 killed:
  - the two re-checked kills, MA112 (fix2-r2) and MA61 (mutants-2: append before stage);
  - three variants of the new rule (head ignored, manifest arm dropped, parent arm dropped);
  - MA110b.
  - MA110 survives (R3-E1).
- Size (MC-15347): 4,965 added lines (production 1,864, tests 3,101), 0.96 of S4a-2's 5,150. Under the 7,725 trigger, so there is no ask.
- Round count: this is S4a-2's third Gate 2 round. Rounds 1 and 2 were substantive [REJECT]s. An [EDITORIAL] round neither counts toward the streak nor breaks it, so no advisor escalation is triggered.

## Findings

### R3-E1. EDITORIAL: S4a-BIGPARENT and the plan amendment still claim the MA110 kill, which the N1 fix made unkillable

- What is claimed:
  - the S4a-BIGPARENT describe title ends "(I12, P4; mutant MA110)" (syncPullRows.test.ts:1741);
  - the appended plan amendment says "Rows S4a-BIGPARENT; mutants MA110, MA110b" (PLAN-S4a.md:1981).
- What holds on this snapshot (executed):
  - R3-MA110 (`kinds: bigParents.has(oid) ? [KIND_LEAF] : [KIND_LEAF, KIND_PARENT]` changed to `[KIND_LEAF, KIND_PARENT]`) survives all four pull suites (215 passed). Round 2 had it killed by BIGPARENT row 1.
  - Why: under the mutant, BIGPARENT row 1's kind-2 shard is located. `checkLeaves` then reads its 16-byte head, and `leafFrameStop` refuses it by its shard type ("A leaf position holds a unit that names further units."). The row asserts only `damaged`/`invalid`, an ordinary close and nothing written, so it passes. The current code refuses the same input at `locate` ("An object is not the kind or size its position names."). Scratch row X6 records both messages.
  - R3-MA110b (the walk marks no big parent) is still killed, but only by the pullTree.test.ts unit row, no longer by BIGPARENT row 1.
- Why EDITORIAL:
  - The hiding class is now guarded by the type rule. MA112 and my three type-rule mutants are killed.
  - The only input on which the S1 kind rule still differs is a kind-2 object of a leaf type at a big-parent position (scratch X7: the current code stops; MA110 gives `prepared`). That shape names no units and hides nothing.
  - The same shape is already accepted below the cap (X4, advisory A-r3-1). The claim is stale, but no unguarded behaviour has a safety consequence.
- Closure: either of these:
  - make the BIGPARENT row 1 frame a leaf type (the X7 shape), so that only the kind rule refuses it and MA110 is killed again;
  - or record MA110 as covered by MA112's rule in the plan amendment, and drop "mutant MA110" from the describe title.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- A-r3-1, the positional unit-type binding (round 2's mechanism note, narrowed by the fix). These are executed diagnostics (scratch-out.txt). In each one no subtree is hidden, and every oid named is located and frame-checked:
  - X3: the root's manifest position holds a kind-2 shard frame. The pull prepares, walks the shard's children as leaves and calls `pull_begin`.
  - X3b: the same shape with a too-new child still stops `newer`, with no `pull_begin`.
  - X4: a kind-2 characterCore frame at a `shards[]` position prepares, and the object is kept in the tree.
  - X5: a kind-1 commit-type frame at a leaf position prepares. Commit is neither the manifest nor a `PARENT_UNIT_TYPES` type, so store2's walks never descend into it.
  - None of these fails P4, I6/M13 or I12. A late stop for lying data after `pull_begin` is already accepted (T9, T15).
  - What S4b must carry: before any replacing write, check that the staged root manifest is a manifest frame and that each staged parent's type fits its position. S4a step 1 does not check either.
  - Cheaper now, as an option: in step 1.3, bind kind 2 to the manifest and the `PARENT_UNIT_TYPES` frames, and the root position to the manifest type. That is a few lines in `handleParent`, and a lying root would then stop with nothing written.
- A-r3-2: `leafFrameStop` (pullTree.ts:101-111) decodes a leaf at or below the cap twice: once in `frameStop`, once for the type. Each `decodeFrame` runs the payload CRC over up to 64 MiB. Doing one decode and mapping its result would halve the CPU of step 1.8 on a large join pull. The behaviour is unchanged either way.
- A-r3-3: S4a-LEAFNET's 599 non-last leaves are kind-1 shard frames (syncPullRows.test.ts:1866-1873), which the new rule now refuses `damaged`/`invalid`.
  - The row still kills MA102a: the largest request is 512 or fewer oids.
  - It still shows that the last leaf is judged, because `newer` wins over `damaged` (syncPull.ts:280-283).
  - A leaf-type frame (for example characterCore) would keep the row about batching alone.
- Carried from round 2, unchanged and not addressed (the fix report says so, as advisories allow):
  - A1: MY21 (carried leaves located) survives;
  - A2: allow only `[KIND_LEAF]` for every fetched leaf;
  - A3: round 1's A1 to A10.

## Rebuttals from the previous round

- The fix report (S4a-impl-fix2-r2.md) makes no rebuttal. Round 2's E1 "NOT ACCEPTED" is answered by a fix (the appended plan section), not by argument. It leaves A1 to A3 unaddressed, which advisories allow.

## Prior substantive findings: closure check

| Round-2 finding | Closure condition | Status | Evidence |
|---|---|---|---|
| N1 | every fetched leaf whose frame type is the manifest or a `PARENT_UNIT_TYPES` type (`decodeFrame` at or below the cap, `frameHeaderStatus` above it) stops before `pull_begin` with nothing written, or is walked | met | `leafFrameStop` (pullTree.ts:101-111) runs `frameStop` first (so `too-new` stays `newer`, discard), then refuses an `ok` frame of the manifest type or any `PARENT_UNIT_TYPES` type with `damaged`/`invalid`. `checkLeaves` judges every fetched leaf with it, whole and by the head (syncPull.ts:572-609, :579). The rule is read the same way as store2's: `PARENT_UNIT_TYPES` is derived from `REFS_TABLE` (refsOf.ts:88-92), and an honest push seals exactly the manifest and those types as kind 2 (portable.ts:166, :229). Every `REFS_TABLE` child of a parent type is a leaf type, so honest data is never refused (the 1,057 green rows agree). Scratch X2 adds one case: a kind-1 manifest frame at the root position is refused too |
| N1 | a kind-1 object of a leaf type at a parent position stays a leaf | met (executed) | no repository row asserts it. The fix report cites "the whole suite passes" (reasoning). Scratch X1, a kind-1 characterCore at `shards[]`, gives `prepared`, the leaf is listed and `pull_begin` is called. The walk's path is unchanged (pullTree.ts:292-296) |
| N1 | rows for arm 1 and arm 2 fail before and pass after | met (executed) | S4a-LEAFTYPE (syncPullRows.test.ts:1777-1840): arm 1, arm 2, a manifest at a leaf position, and the head path above the cap. On the round-2 code all 4 fail with "Expected a stop, got prepared" (repro-r2code.txt). They pass now |
| N1 | a mutant that drops the type check is killed | met (executed) | R3-MA112 (the condition replaced by `false`): 4 failed. My variants: head ignored (`decodeFrame` for the type above the cap): 1 failed, the head row; manifest arm dropped: 1 failed, the manifest row; parent arm dropped: 3 failed. The fake's `leafHead` returns exactly 16 bytes (syncNativeFake.ts:731-746), so the head row really exercises `frameHeaderStatus` |
| N1 | the plan or the stage handoff records the rule | met | PLAN-S4a.md:1982 (steps 1.7 and 1.8, T7 and T8, row S4a-LEAFTYPE, MA112) |
| E1 | the plan or the stage handoff records each amendment and id | met | PLAN-S4a.md:1979-1986 records each item round 2 listed: the S1 rule, the N1 rule, S4a-REQ `order` with MA46 equivalent, the unreachable guards, `PullDeps extends PushDeps`, `decisionBaseOf`, the injected deps, MA110 to MA112, the rows BIGPARENT, RUNSTOP and LEAFNET, and the K10 note. The MA110 attribution is now stale (R3-E1) |
| E2 | wrap the module-doc sentence | met | syncPull.ts:42-44, at 127, 123 and 62 characters |

## Hand-back checklist against the diff (MC-329)

| Hand-back entry (S4a-impl-fix2-r2.md) | Diff |
|---|---|
| Files: pullTree.ts `leafFrameStop`; syncPull.ts `checkLeaves` and the doc wrap; syncPullRows.test.ts S4a-LEAFTYPE (4 rows); PLAN-S4a.md amendments | matches: exactly these three source files differ from the round-2 mirror (+17, +1 and +67 lines), and the plan has +9 lines. LF kept (0 CR in all three) |
| "Rust unchanged (cargo not run)" | true: the Rust files are byte-identical to round 2. I ran cargo anyway: 369 passed |
| N1 rows "4 of 4 failed ... before, 4 pass after" | reproduced |
| MA112 killed, 4 failed | reproduced |
| "kind-1 leaf type stays a leaf: met (unchanged path; the whole suite passes)" | true. The evidence offered was reasoning; scratch X1 executes it |
| E1 met (plan), E2 met | true. The plan carries the stale MA110 attribution (R3-E1) |
| A1, A2, A3 not addressed | true; advisory |
| Verification: 1,057 passed / 9 skipped; 119; check 0 errors, 9 warnings | reproduced on this snapshot |
| d4 to d6 and fix2-r1 entries | unchanged files. The round-1 and round-2 tables stand (S4a-gate2-2-r1.md, S4a-gate2-2-r2.md) |

## Contracts checked, with their failure scenarios

This round: I re-read pullTree.ts in full, syncPull.ts:1-960 in full and pullClasses.ts:60-260, ran the suites below, and ran the mutants and diagnostics listed. Files byte-identical to round 2 keep the round-1 and round-2 checks; I re-ran their suites.

- **Pre-commit write path.**
  - Failure scenario: a write to a key present at classification, a write before `pull_begin`, a write through a writer outside the key's folder, a raced key overwritten, or a moved item appended before it is staged.
  - Holds:
    - `writeAsset` (syncPull.ts:806-841) notes the key, re-checks `has`, opens `${dirOf(key)}/incoming-<uuid>`, aborts the writer on any failure and hashes literal keys again after `finish`;
    - `move` stages before it appends (:717-722), and R3-MA61 (the order swapped) is killed by 3 rows, K9 among them;
    - `pull_begin` comes after every step-1 check and the ask (:480-484);
    - the only native writes are `pullBegin`, `stageObjects` and `pullAddReplacing` (enumerated).
- **Additive inlays under `withInlayLock`.**
  - Failure scenario: a write outside the lock, over a present meta, or for a legacy-only id.
  - Holds (:875-904). A legacy-only id or a present id with other bytes is moved after the lock is released.
- **Untrusted folder data.**
  - Failure scenario: a lying root steers a unit past the frame or type checks, or past oid binding, kind and size, the hash-name binding or the key-set check.
  - N1's door is closed (above). Oid binding and reply matching hold (pullTree.ts:201-210, syncPull.ts:295-304, :594-600).
  - The `too-new` and `damaged` mappings hold (`frameStop`, pullTree.ts:85-94).
  - Kind and size come from `locate` (syncPull.ts:555-568).
  - The hash-name binding holds (pullClasses.ts:236-245).
  - The key-set check holds: `foldKey` is NFC then `toLowerCase` (:65-67); rules 1-5 (:137-228); the probe's `folder` and `cannot-hold` answers (:93-113).
  - Residual positional type binding: A-r3-1, advisory.
- **Decision-time read and A-1.**
  - Failure scenario: the base read after the local build, a too-new commit key mapped to a damaged store, or `pre.omitted` taken from the filtered build.
  - Holds: `decisionBaseOf` runs before `buildLocal` (:413-426) and maps `too-new` to `newer`; `preOmittedOf` takes the full listings (:453-455). Unchanged since round 1.
- **Low-space ask (MC-15340).**
  - Failure scenario: a write before the answer, or Cancel closing ordinarily.
  - Holds: the ask is last before `pull_begin` (:470-478). `declined` closes with discard (:198-203).
- **S4a/S4b boundary.**
  - Failure scenario: a hold, a commit, a replacing write or a base advance in S4a, or a PullPrepared without the stage S4b reads.
  - Holds: no such call exists (native-call enumeration; store writes only at :820 and :958). PullPrepared is as round 1 checked. No module outside src/ts/drive/sync imports syncPull, pullTree or pullClasses (grep: 0 files).
- **INV-REF.**
  - Failure scenario: two refs that share an oid are classified or written as one.
  - Holds: items are keyed per ref (:356-360, :457), and the oid is used only for fetch, stage and presence. Unchanged.
- **S4a-1 leftovers closed here.**
  - Failure scenario: a stale `cannot` name, or a vector consumer that skips an empty family.
  - Holds:
    - pull.rs doc and the tests_pull.rs test name say `cannot-hold`;
    - grep for `'cannot'` in src/ts/drive/sync/*.ts: 0 matches;
    - the Rust consumer's three `should_panic` rows pass;
    - the TS consumer gap stays as mutants-2 recorded it (low, advisory).
- **.bin/.rtb compatibility.**
  - Failure scenario: the frame.ts refactor changes how a frame is classified, or a restore guard regresses.
  - Holds: formatFrame, formatGoldenVectors, formatRefCodec and the 7 rtb suites are green (in the 33), and the S4-RESTORE guards pass 119 with the flag. The frame.ts diff is unchanged since round 1.

## Evidence

All runs were on this Linux host (node v26.15.1, vitest 4.1.12, cargo with the worktree's lockfile, `--locked`) against the snapshot above. Logs are under /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2s2r3/.

1. vitest in the worktree:
   - command: `node node_modules/vitest/vitest.mjs run src/ts/drive/sync src/ts/storage/tests/store2/rtb src/ts/storage/tests/store2/formatFrame.test.ts src/ts/storage/tests/store2/formatGoldenVectors.test.ts src/ts/storage/tests/store2/formatRefCodec.test.ts`;
   - result: 33 files passed, 1,057 passed, 9 skipped; exit 0 (vitest-sync.txt);
   - file list: vitest-sync-files.txt (`vitest list --filesOnly`, 33 files: 23 sync, 3 format, 7 rtb).
2. S4-RESTORE guards (the six `src/ts/drive/tests/restoreClears*.test.ts` and `rtbRestoreInstall.svelte.test.ts`):
   - plain: 7 files and 51 tests failed, exit 1. The messages are "the preparation ended ended" (38), "Cannot read properties of undefined (reading 'getItem')" and the vi.mock error that follows from it. This is the host caveat rounds 1 and 2 recorded, and round 1 showed the same 51 on the S4a-1 tree.
   - `NODE_OPTIONS=--localstorage-file=<scratch>` with `--no-file-parallelism`: 7 files, 119 passed, exit 0.
   - Logs: vitest-restore-plain.txt, vitest-restore-ls.txt.
3. `cd src-tauri && cargo test --lib --locked sync_folder`: `test result: ok. 369 passed; 0 failed; 1 ignored`, exit 0 (cargo-sync.txt). The only warning is an unrelated unused import.
4. `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: `COMPLETED 12385 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0 (check.txt).
5. Reproducer (mirror):
   - the round-2 pullTree.ts and syncPull.ts, copied from the round-2 mirror, run under the current syncPullRows.test.ts;
   - result: 4 failed, all the S4a-LEAFTYPE rows with "Expected a stop, got prepared"; 128 passed;
   - restored and checked with cmp (repro-r2code.txt).
6. Mutants (tools/mut.py):
   - Setup:
     - each mutant is one exact-string edit with a match count of 1 asserted, applied to the mirror and restored from the worktree with a byte check;
     - baseline: 4 files, 215 passed (mut-baseline.txt);
     - run set: syncPullRows, syncPull, pullClasses and pullTree tests.
   - Results (mut-run.txt, mutants.jsonl, logs/):
     - R3-MA112: KILLED, 4 failed (the LEAFTYPE rows);
     - R3-MH1, head ignored for the type: KILLED, 1 failed (the head row);
     - R3-MH2, manifest arm dropped: KILLED, 1 failed (the manifest row);
     - R3-MH3, parent arm dropped: KILLED, 3 failed (arm 1, arm 2 and the head row);
     - R3-MA61, append before stage in `move`: KILLED, 3 failed (the inlay-moved row, K9, "a moved item is staged before it is appended");
     - R3-MA110b: KILLED, 1 failed (the pullTree `bigParents` row);
     - R3-MA110: SURVIVED, 215 passed (R3-E1).
   - After the runs, `diff -rq` of src (worktree against mirror, node_modules excluded) shows only my scratch test file.
7. Diagnostics: scratch rows in the mirror only, in src/ts/drive/sync/tests/scratchR3.test.ts (a copy of syncPullRows.test.ts plus 8 rows). Outputs are in scratch-out.txt:
   - X1, a kind-1 characterCore at `shards[]`: `prepared`, the leaf listed, `pullBegin` true;
   - X2, a kind-1 manifest at the root position over a too-new leaf: `damaged`/`invalid`, "A leaf position holds a unit that names further units.", `pullBegin` false;
   - X3, a kind-2 shard at the root position: `prepared`, the child fetched, `pullBegin` true;
   - X3b, the same with a too-new child: `newer`, `pullBegin` false;
   - X4, a kind-2 characterCore at `shards[]`: `prepared`, in the tree;
   - X5, a kind-1 commit frame at `fixed.config`: `prepared`;
   - X6, the BIGPARENT row 1 shape: on the current code, `damaged`/`invalid` "An object is not the kind or size its position names."; under MA110, `damaged`/`invalid` "A leaf position holds a unit that names further units.";
   - X7, a kind-2 characterCore at a big-parent position: on the current code, `damaged`/`invalid` (kind); under MA110, `prepared`.
8. Source reads (decision-critical):
   - pullTree.ts:1-371;
   - syncPull.ts:1-960;
   - pullClasses.ts:60-260;
   - syncView.ts:95-210;
   - portable.ts:150-240;
   - refsOf.ts:1-140;
   - versions.ts:56-96 (`UNIT_TYPE`);
   - syncNativeFake.ts:725-746;
   - syncPullRows.test.ts:100-300 and :1736-1890;
   - the frame.ts, pull.rs and tests_pull.rs diffs;
   - PLAN-S4a.md:127-296, :486-520 and :1979-1986;
   - Agents/mc/sync4a.md.
9. Line endings: 0 CR in pullTree.ts, syncPull.ts and syncPullRows.test.ts; all are LF, as round 2 recorded for every file.

## Size (MC-15347)

- `git diff --shortstat -- src src-tauri`: 10 files, +269 / -73.
  - Production: +116 / -42 (pull.rs 1/1, inlayPlain.ts 32/17, syncPush.ts 57/15, frame.ts 26/9).
  - Tests: +153 / -31 (tests_pull.rs 2/2, tests_vectors.rs 54/13, inlayPlain.test.ts 42/1, syncNativePull.test.ts 3/3, syncPushRows.test.ts 40/2, syncVectors.test.ts 12/10).
- `wc -l` of the untracked files:
  - production: pullClasses.ts 417, pullTree.ts 371, syncPull.ts 960 (1,748);
  - tests: pullClasses.test.ts 550, pullTree.test.ts 289, syncPull.test.ts 219, syncPullRows.test.ts 1,890 (2,948).
- Added lines:
  - production 1,864;
  - tests 3,101;
  - 4,965 in all, 0.96 of the ruled 5,150 (round 2: 4,880; +85 this round).
- The 7,725 trigger is not reached, so there is no ask.

## Artifacts (outside the repository)

Under /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2s2r3/:

- Tree checks:
  - tree-before.sha256 and tree-after.sha256 (identical);
  - status-before.txt and status-after.txt (identical).
- Diff since round 2: fix-r2.diff.
- Run logs:
  - runs.sh;
  - vitest-sync.txt and vitest-sync-files.txt;
  - vitest-restore-plain.txt and vitest-restore-ls.txt;
  - cargo-sync.txt and check.txt;
  - repro-r2code.txt;
  - mut-baseline.txt, mut-run.txt, mutants.jsonl, logs/R3-*.txt;
  - scratch-r3.txt, scratch-ma110-cur.txt, scratch-ma110-mut.txt, scratch-out.txt.
- Tools: tools/mut.py.
- Trees and inputs:
  - mirror/: an rsync of the worktree without .git, node_modules, src-tauri/target or Agents, with node_modules symlinked. It holds src/ts/drive/sync/tests/scratchR3.test.ts;
  - ls.sqlite*: the localStorage file.
- No repository file other than this report was written. No git or index write was made. No Rust mutant was built. The worktree's git-ignored vitest and cargo caches were updated by the required runs.
