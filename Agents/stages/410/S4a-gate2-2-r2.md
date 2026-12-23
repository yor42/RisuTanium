[REJECT]

# S4a-2 Gate 2, round 2 (opus-reviewer): the TS pull, steps 1 to 3 (#2583, #410 S4a)

## Summary

- Snapshot reviewed: worktree /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD 3efe3952e (S4a-1, Gate 2 passed). The change is the uncommitted S4a-2 diff limited to src/** and src-tauri/**:
  - 10 tracked files, `git diff --shortstat -- src src-tauri`: +269 / -73 (the same as round 1);
  - 7 untracked files, 4,611 lines.
  - Since round 1 only four files changed: pullTree.ts, syncPull.ts, tests/pullTree.test.ts and tests/syncPullRows.test.ts. I diffed them against my round-1 mirror (fix-prod.diff, fix-rows.diff). Every other file is byte-identical to the one round 1 reviewed.
  - A sha256 manifest of the 7,932 files under src and src-tauri/src was identical before my first run and after my last, and `git status --short` was unchanged.
- Plan: PLAN-S4a.md r10 (Gate 1 passed). Rulings MC-15340 to MC-15348, all Kind: product ruling. No scope cut is cited.
- Round-1 findings:
  - S1 (a parent-kind object above the read cap at a parent position): CLOSED.
  - S2 (`pullRun` throws when the session cannot open): CLOSED.
  - S3 (no killing row for the leaf batching, the stage set and the carry rule): CLOSED. One clause of S3(c) has no assertion, and I move it to advisory A1 with the evidence that changed.
  - E2 and E3: closed. E1 is still open, as E1 below.
- Verdict [REJECT]. One new SUBSTANTIVE finding, N1 (defect, blocks-merge, plan-level), and two EDITORIAL findings.
  - N1 is the same class as round 1's S1 through another door. The pull decides which objects are parents by their position and their folder kind. Store2 decides by the frame's unit type (`PARENT_UNIT_TYPES`). A fetched "leaf" whose frame is a parent type is passed through, so the subtree it names is never located, frame-checked or staged.
  - Executed on the fake: two lying shapes return `prepared` with `pullBegin` in the log, and a too-new unit inside each is never judged. The same unit under an honest shard stops `newer`.
- Required runs, all executed on this snapshot:
  - vitest over src/ts/drive/sync, the store2 rtb suites and the frame suites: 33 files, 1,053 passed, 9 skipped;
  - the S4-RESTORE guards: 119 passed with a localStorage file; the plain run fails 51 for the same host reason as round 1;
  - `cargo test --lib --locked sync_folder`: 369 passed, 1 ignored;
  - `pnpm check`: 0 errors, 9 warnings.
- Mutants on a scratch mirror: 8 of mine.
  - 7 killed. Among them are the two fix kills I was asked to re-check, MA110 and MA111, plus MA102a, MY16, MY17 and MY19 (round 1's survivors) and a walk-side variant of MA110.
  - 1 survives: MY21 (carried leaves also located), advisory A1.
  - Reproducers: on the round-1 production code, S4a-BIGPARENT fails ("Expected a stop, got prepared") and S4a-RUNSTOP fails (`SyncNativeError: busy`). Both pass now.
- Size (MC-15347): 4,880 added lines (production 1,846, tests 3,034), 0.95 of S4a-2's 5,150. Under the 7,725 trigger, so there is no ask.
- Round count: this is S4a-2's second Gate 2 round and its second consecutive substantive [REJECT]. Per the rules, the mechanism should be reconsidered at this second rejection; see "Mechanism note". A third substantive [REJECT] would need an advisor before a fourth revision.

## Findings

### N1. SUBSTANTIVE: a leaf whose frame is a parent unit type hides a subtree from the walk

- Classification: defect.
- Follow-up class: blocks-merge. It fails an acceptance row, P4 (a lying root with a too-new leaf refuses `newer` before any write), and the I6/M13 rule (every needed oid is located and read). Both are read against store2's own walk. This is the same row and the same consequence as round 1's S1. The fix is small and sits next to touched code (`frameStop`, `checkLeaves`).
- plan-level: yes.
  - Step 1.3 takes parents by position (`MANIFEST_PARENT_PATHS`) and by folder kind: a kind-1 object at a parent position is a leaf.
  - Step 1.7 allows "a parent's child 1 or 2", so a kind-2 object is accepted at a leaf position.
  - Steps 1.8, T7 and T8 map only `too-new` and `damaged` frames. No arm covers a leaf whose frame type is the manifest or a `PARENT_UNIT_TYPES` type.
- Governing contract:
  - P4 and I12: no too-new object passes before step 2.
  - I6 and M13: every needed oid is located and read.
  - A-S4a-1 and the PullPrepared shape: S4b reads no folder after step 3.
  - Invariants "Security": folder bytes are untrusted, and every check on folder data maps every status.
  - Store2 descends into exactly `PARENT_UNIT_TYPES` and treats every other type as a leaf (refsOf.ts:82-92; rtb/rows.ts:49-50). The honest S3 push seals exactly the manifest and those types as kind 2 and every other unit as kind 1 (portable.ts:164-178, :226-229).
- Reachable input: a lying root, the same threat model as P4, P12, P19 and round 1's S1. Any pusher that holds the folder key can make one, with the oid computed over the kind it claims. The honest S3 push never produces either shape below.
  - Arm 1: a manifest `shards[]` entry names a kind-1 object (oid `oidOf(kId, 1, frame)`) whose plaintext is a shard frame. Its `entries[].core` names a unit with a too-new frame.
  - Arm 2: an honest kind-2 shard's `entries[].core` (a leaf position) names a kind-2 object holding a shard frame, which in turn names a too-new unit.
- Code:
  - pullTree.ts:275-279 takes a kind-1 object at a parent position as a leaf without looking at its frame type.
  - pullTree.ts:301-306 puts every child of a non-manifest parent into `leafCandidates`.
  - syncPull.ts:533 locates a fetched leaf with kinds `[KIND_LEAF, KIND_PARENT]`, except for big parents.
  - `checkLeaves` (syncPull.ts:572-608) runs `frameStop`, which reads only `status` (pullTree.ts:85-94). `decodeFrame` and `frameHeaderStatus` both return `type` on `ok` (frame.ts, `FrameHeaderResult`).
  - The S4a-LEAFNET fixture itself builds 600 kind-1 shard frames that name `core` units the folder does not hold. Only its too-new last leaf stops that pull.
- Expected: stop before `pull_begin` with nothing written, or walk the object as a parent (locate, frame-check and stage its children).
- Observed (executed; scratch rows in the mirror, scratch-types-out.txt):
  - arm 1: `{"kind":"prepared","shardIsLeaf":true,"childListed":false,"pullBegin":true}`;
  - arm 2: `{"kind":"prepared","innerIsLeaf":true,"childListed":false,"pullBegin":true}`;
  - control (the same too-new unit under an honest kind-2 shard at a parent position): `{"kind":"stopped","stop":{"code":"newer",...},"pullBegin":false}`.
- Affected scope:
  - S4a: a pull pending is made durable and additive keys are written for a target whose store2 tree S4a never fetched whole. Nothing local is replaced.
  - S4b: its commit would write a parent-type unit whose children are neither staged nor fetchable (A-S4a-1), so the local tree would reference absent units. The other way out is a stop at commit with a durable pull pending that blocks pushes until it is dropped.
  - No page caller exists yet (H3:12).
- Why this cannot wait for S4b: S4b reads no folder after step 3, so it can only stop late, after `pull_begin` and the additive writes, and leave a pull pending. A step-1 stop leaves nothing.
- Closure condition:
  - every fetched leaf whose frame type (`decodeFrame` at or below the cap; `frameHeaderStatus` from the head above it) is the manifest or a `PARENT_UNIT_TYPES` type either stops before `pull_begin` with nothing written (`damaged`/`invalid` fits T6 and T7; the code is the designer's) or is walked as a parent;
  - a kind-1 object of a leaf type at a parent position stays a leaf (the S3 precedent, syncView.ts:127-129);
  - rows for arm 1 and arm 2 fail on this snapshot (`prepared`, `pullBegin`) and pass after;
  - a mutant that drops the type check is killed;
  - the plan or the stage handoff records the rule (steps 1.7 and 1.8, a T7 and T8 arm).

### E1. EDITORIAL: plan amendments and new ids are still recorded only in the fix report

- Round 1's E1 closure was "the plan, or the stage handoff, records each". STAGE_HANDOFF.md is still the S0 file (last commit 9f8d3063f), and the plan is unchanged. The items sit only in S4a-impl-fix2-r1.md:
  - S4a-REQ `order`, and MA46 equivalent;
  - T5 `unstable`, S4a-BUILDSTOP's second arm and MA87's second half, all unreachable;
  - the `oneClassEach` call-site net, unreachable;
  - the amendments `PullDeps extends PushDeps`, `decisionBaseOf` and the injected deps.
- This round adds more items with no plan text:
  - S1's rule: a parent position the reader answers `tooLarge` allows kind 1 only, and a kind 2 there is `damaged`/`invalid`, ordinary close (T6);
  - mutants MA110 and MA111;
  - rows S4a-BIGPARENT, S4a-RUNSTOP and S4a-LEAFNET;
  - S4a-CRASH has no K10 crash-point row (see the rebuttal below).
- Closure: the plan or the stage handoff records each, with N1's rule once it is chosen.

### E2. EDITORIAL: the corrected module-doc sentence overruns its block

- syncPull.ts:43 now names `newer`, which closes round 1's E2. The line is 183 characters, while the rest of the doc block wraps at about 130.
- Closure: wrap it as the block does.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- A1 (S3(c) moved here; what changed): the "not located" clause of my round-1 closure has no assertion. Mutant MY21 (`locateAll` given every leaf, carried ones included) survives all four pull suites (211 passed).
  - I traced its only effect: carried leaves join the `locate` request. A carried leaf whose pack is gone would then stop the pull `missing`, although this PC does not need it. Nothing is written or staged differently, since `checkLeaves` and `stagePlan` still take `fetched`.
  - An assertion in S4a-PUSHAFTERPULL that the `locate` oid log holds no carried oid would kill it.
- A2: once N1's rule exists, a kind-2 object at a leaf position is never honest (portable.ts makes kind 2 only for parent types). Allowing only `[KIND_LEAF]` for every fetched leaf would then be one more cheap check.
- A3: round 1's advisories A1 to A10 are not addressed (the fix report says so). They are carried unchanged, and none blocks.
- Observation: src/ts/drive/sync/node_modules/.vite/ (66 vitest cache files, git-ignored) was already present before my first run. A vitest run rooted in that folder made it. It is not a finding.

## Rebuttals from the previous round

- E3, "partly: no K10 row added (K10 state asserted by other rows)": ACCEPTED. Round 1's closure allowed "correct the table", and the fix report states it. The K10 state, an entry durable in `replacing` after `pull_add_replacing`, is asserted by S4a-MOVEASSET and S4-SPLIT (syncPullRows.test.ts:1319, :1367, :1411, :1433), and a crash after the append leaves the same record. Recording it in the plan is E1.
- E1, "recorded here, not in plan": NOT ACCEPTED as a closure. The fix report is neither the plan nor the stage handoff (E1 above). It is editorial only.
- The fix report makes no other rebuttal.

## Prior substantive findings: closure check

| Round-1 finding | Closure condition | Status | Evidence |
|---|---|---|---|
| S1 | a kind-2 object at a parent position that the walk cannot read whole stops before `pull_begin` with nothing written | met | `Walk.bigParents` (pullTree.ts:124, :145-147, :264-269); `locateAll` allows `[KIND_LEAF]` for them (syncPull.ts:531-533), so kind 2 is a T6 lie and gives `damaged`/`invalid` with an ordinary close. S4a-BIGPARENT row 1 asserts `expectNothingWritten(..., 'ordinary')`. It fails on round-1 code ("Expected a stop, got prepared") and passes now. MA110 and MA110b are killed |
| S1 | a kind-1 object above the cap at a parent position stays a header-checked leaf | met | S4a-BIGPARENT row 2: a too-new kind-1 shard frame gives `newer` with discard; `readObjectCap: 1` sends it through `leafHead` |
| S1 | the pullTree row and the comment state the rule | met | the pullTree.test.ts row asserts `bigParents` `[]` and then `[shardOid]`; the pullTree.ts:265-266 comment states the invariant. It holds no history and no line numbers |
| S1 | a carried big-parent oid | holds by reading | the oid binds the kind (`oidOf`, objectIds.ts:91-93), so a carried oid is a kind-1 local leaf |
| S2 | `pullRun` maps a native or portable error from `withSyncSession` to a stop | met | syncPull.ts:176-192 has the push's shape (syncPush.ts:276-302). `stopFromError` gives null for a crash, which is rethrown. Every error inside the callback is already a value from `pullPrepare` (:365-375), so `closesWithDiscard` still sees `newer` |
| S2 | a row: a busy session open answers `stopped`/`busy` with no `pullBegin` | met | S4a-RUNSTOP fails on round-1 code (`SyncNativeError: busy`) and passes now. MA111 is killed |
| S3(a) | at least 513 leaves, no `readObjects` request over 512, every leaf judged | met | S4a-LEAFNET: 600 leaves, the maximum request is at most 512, and the last (too-new) leaf gives `newer`. MA102a is killed |
| S3(b) | the stage holds every tree object and fetched leaf, and the leaves are marked staged | met | P1's new assertions (syncPullRows.test.ts:294-300). MY16 and MY17 are killed |
| S3(c) | carried leaves keep their tail and are neither located nor staged | met for the carry and the stage; the "not located" clause moved to A1 | the S4a-PUSHAFTERPULL assertions (:1707-1713). MY19 is killed; MY21 survives (A1) |

## Hand-back checklist against the diff (MC-329)

| Hand-back entry (d4-d6, fix2-r1) | Diff |
|---|---|
| d4 to d6 entries | unchanged since round 1, and so is every file they cover except the four above. Round 1's table stands (S4a-gate2-2-r1.md, "Hand-back checklist") |
| fix2-r1 "Files" | matches: only pullTree.ts, syncPull.ts, pullTree.test.ts and syncPullRows.test.ts differ from my round-1 mirror. No Rust change; LF kept (0 CR in all 7 new and 4 changed files) |
| fix2-r1 S1 "met", decision `damaged`/`invalid` | matches the source (above). The decision is the coder's and has no plan text (E1) |
| fix2-r1 S2, S3a, S3b, S3c "met" | matches, except S3c's "not located" (A1) |
| fix2-r1 E2 "met" | matches (E2 above is the wrap) |
| fix2-r1 E3 "partly" | matches (rebuttal ACCEPTED) |
| fix2-r1 verification: 1,053 / 9 skipped; 119; check 0 errors; mutants killed | reproduced: 1,053 passed and 9 skipped; 119 with the localStorage file; 0 errors and 9 warnings; MA110 and MA111 killed in my runs. "cargo not run: no Rust change" is true; I ran it: 369 passed |

## Contracts checked, with their failure scenarios

Round 1's checks were made on files that are byte-identical now, apart from the syncPull.ts and pullTree.ts hunks above. Those checks stand: see S4a-gate2-2-r1.md, "Contracts checked". What this round re-checked:

- **Pre-commit write path.**
  - Failure scenario: a write to a key present at classification, a write before `pull_begin`, or a raced key overwritten.
  - Re-read syncPull.ts:798-863. Each additive asset is noted, re-checked with `has`, written through a writer opened in its key's own folder, aborted on any failure before `finish` resolves, and hashed again after `finish` for literal keys. A present key is moved: staged first, then appended. Holds. The hunks this round touch none of it.
- **Inlays under `withInlayLock`.**
  - Failure scenario: a write outside the lock, or a write over a present meta.
  - Re-read syncPull.ts:874-958. Holds.
- **Untrusted folder data.**
  - Failure scenario: a lying root steers the tree past the checks.
  - S1's door is closed. The frame-type door is open: N1.
  - Oid binding, the `too-new` and `damaged` mappings, kind and size from `locate`, the hash-name binding and the key-set check hold as in round 1.
- **The run frame.**
  - Failure scenario: a stop thrown as an exception, or a crash turned silent.
  - Holds (S2 closure). The new catch turns only `PullAbort`, `SyncNativeError` and `PortableError` into values. A `TypeError` or `RangeError` still propagates, as the push does.
- **Decision-time read and A-1, the low-space ask (MC-15340), the S4a/S4b boundary (no hold, no commit, no replacing write), INV-REF, the S4a-1 leftovers, and .bin/.rtb compatibility.**
  - These files are unchanged. Round 1's checks stand.
  - The suites are green on this snapshot: vitest 1,053; cargo 369, the three `should_panic` consumer rows included; frame, golden and rtb suites; S4-RESTORE 119 with the flag.
  - No module outside src/ts/drive/sync imports syncPull, pullTree or pullClasses (grep: 0 matches).

## Mechanism note (second consecutive rejection)

- S1 and N1 share one cause: the pull's walk decides the tree's shape by a different rule than the store it feeds. The walk uses position and folder kind; store2 uses the frame type, `PARENT_UNIT_TYPES`.
- A bounded change removes the class: bind the kind to the frame type at every position. Kind 2 holds exactly the manifest and the `PARENT_UNIT_TYPES` frames; kind 1 holds every other frame. Refuse any object where the two disagree, from its frame or its head (the type byte is in the 16-byte header).
- The position rule then only decides where to descend, and a lying kind or type cannot hide a subtree. This is advisory; the designer chooses the mechanism.

## Evidence

All runs were on this Linux host (node v26.15.1, vitest 4.1.12, cargo with the worktree's lockfile, `--locked`) against the snapshot above. Logs are under /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2s2r2/.

1. `node node_modules/vitest/vitest.mjs run src/ts/drive/sync src/ts/storage/tests/store2/rtb src/ts/storage/tests/store2/formatFrame.test.ts src/ts/storage/tests/store2/formatGoldenVectors.test.ts src/ts/storage/tests/store2/formatRefCodec.test.ts`: 33 files passed, 1,053 passed, 9 skipped; exit 0 (vitest-sync.txt).
2. S4-RESTORE guards (the six `src/ts/drive/tests/restoreClears*.test.ts` and `rtbRestoreInstall.svelte.test.ts`):
   - plain: 7 files failed, 51 tests, all from the host's missing localStorage ("Cannot read properties of undefined (reading 'getItem')", "the preparation ended ended"), as in round 1;
   - round 1 showed the same 51 failures on the S4a-1 tree, and no file these guards import changed since;
   - with `NODE_OPTIONS=--localstorage-file=<scratch>` and `--no-file-parallelism`: 7 files, 119 passed.
   - Logs: vitest-restore-plain.txt, vitest-restore-ls.txt.
3. `cd src-tauri && cargo test --lib --locked sync_folder`: `test result: ok. 369 passed; 0 failed; 1 ignored` (cargo-sync.txt). The only warning in sync scope is an unrelated unused import in saf_tree/key.rs.
4. `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: `COMPLETED 12385 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`; exit 0 (check.txt).
5. Mutants (tools/mut.py):
   - Setup:
     - each mutant is one exact-string edit with a match count of 1 asserted, applied to the scratch mirror and restored from the worktree;
     - baseline in the mirror: 4 files, 211 passed (mut-baseline.txt);
     - run set: syncPullRows, syncPull, pullClasses and pullTree tests.
   - KILLED:
     - R2-MA110 (big-parent kinds back to `[1, 2]`): 1 failed, S4a-BIGPARENT row 1;
     - R2-MA110b (the walk marks no big parent): 2 failed, the pullTree row and BIGPARENT row 1;
     - R2-MA111 (the run-frame catch rethrows): 1 failed, S4a-RUNSTOP;
     - R2-MA102a (`readEach` unbatched): 1 failed, S4a-LEAFNET;
     - R2-MY16 (fetched leaves not staged): 1 failed, P1;
     - R2-MY17 (tree objects not staged): 1 failed, P1;
     - R2-MY19 (no leaf carried): 1 failed, S4a-PUSHAFTERPULL.
   - SURVIVED: R2-MY21 (carried leaves located), 211 passed (A1).
   - After the runs, the mirror's src equals the worktree's, apart from my scratch test file and the worktree's ignored vitest cache.
   - Results: mut-run.txt, mutants.jsonl, logs/.
6. Reproducers: round-1 syncPull.ts and pullTree.ts (from the round-1 mirror) were put in the scratch mirror under the current tests, then restored.
   - 3 failed: the pullTree `bigParents` row ("expected undefined to deeply equal []"), S4a-BIGPARENT row 1 ("Expected a stop, got prepared") and S4a-RUNSTOP (`SyncNativeError: busy`).
   - 147 passed. Log: repro-r1code.txt.
7. N1 scratch rows (mirror only, tests/scratchTypes.test.ts, a copy of syncPullRows.test.ts plus three rows): results in scratch-types-out.txt, quoted under N1.
8. Source reads (decision-critical):
   - syncPull.ts:1-330, :365-660, :636-959;
   - pullTree.ts:1-354;
   - syncPush.ts:265-320;
   - syncSession.ts:57-102;
   - syncView.ts:100-205;
   - portable.ts:150-235;
   - objectIds.ts:91-93;
   - refsOf.ts:80-92 and :41-66;
   - rtb/rows.ts:1-50;
   - the frame.ts diff.
9. Line endings: 0 CR in the 7 new and 4 changed files; all are LF, as at HEAD.

## Size (MC-15347)

- `git diff --shortstat -- src src-tauri`: 10 files, +269 / -73.
  - Production: +116 / -42 (pull.rs 1/1, inlayPlain.ts 32/17, syncPush.ts 57/15, frame.ts 26/9).
  - Tests: +153 / -31 (tests_pull.rs 2/2, tests_vectors.rs 54/13, inlayPlain.test.ts 42/1, syncNativePull.test.ts 3/3, syncPushRows.test.ts 40/2, syncVectors.test.ts 12/10).
- `wc -l` of the untracked files:
  - production: pullClasses.ts 417, pullTree.ts 354, syncPull.ts 959 (1,730);
  - tests: pullClasses.test.ts 550, pullTree.test.ts 289, syncPull.test.ts 219, syncPullRows.test.ts 1,823 (2,881).
- Added lines:
  - production 1,846;
  - tests 3,034;
  - 4,880 in all, 0.95 of the ruled 5,150 (round 1: 4,756).
- The 7,725 trigger is not reached, so there is no ask.

## Artifacts (outside the repository)

The artifacts are under /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2s2r2/:

- Tree checks:
  - tree-before.sha256 and tree-after.sha256 (identical);
  - status-before.txt and status-after.txt (identical).
- Diffs since round 1: fix-prod.diff and fix-rows.diff.
- Run logs:
  - vitest-sync.txt, vitest-restore-plain.txt, vitest-restore-ls.txt, cargo-sync.txt, check.txt;
  - mut-baseline.txt, mut-run.txt, mutants.jsonl, logs/R2-*.txt;
  - repro-r1code.txt;
  - scratch-types.txt and scratch-types-out.txt.
- Tools: tools/mut.py.
- Trees and inputs:
  - mirror/: an rsync of the worktree, without .git, node_modules, src-tauri/target or Agents, with node_modules symlinked. It holds src/ts/drive/sync/tests/scratchTypes.test.ts;
  - ls.sqlite*: the localStorage file;
  - r1files.txt and r2files.txt: file lists.
- No repository file other than this report was written. No git or index write was made. No Rust mutant was built.
