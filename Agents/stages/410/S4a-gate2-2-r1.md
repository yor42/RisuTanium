[REJECT]

# S4a-2 Gate 2, round 1 (opus-reviewer): the TS pull, steps 1 to 3 (#2583, #410 S4a)

## Summary

- Snapshot reviewed: worktree /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD 3efe3952e (S4a-1, Gate 2 passed). The change is the uncommitted S4a-2 diff limited to src/** and src-tauri/**:
  - 10 tracked files, `git diff --shortstat`: +269 / -73;
  - 7 untracked files (pullClasses.ts, pullTree.ts, syncPull.ts and four test files), 4,487 lines.
  - Agents/** excluded. A sha256 manifest of all 7,932 files under src and src-tauri/src was taken before my first run and compared after my last: identical; `git status --short` unchanged.
- Plan: PLAN-S4a.md r10 (Gate 1 passed). Rulings MC-15340 to MC-15348 (Agents/mc/sync4a.md), all Kind: product ruling; no scope cut is cited.
- Verdict [REJECT]: three SUBSTANTIVE findings, three EDITORIAL.
  - S1 (defect, blocks-merge): a parent-kind object that `read_objects` answers `tooLarge` at a parent position is taken as a leaf. Its subtree is never located, frame-checked or staged, and a too-new leaf inside it reaches `pull_begin` and the additive writes (I12, P4). Executed on the fake.
  - S2 (defect, fix-in-this-PR): `pullRun` lacks the push's outer stop mapping. A `busy` or `io` session open (or a failed slot read) throws instead of returning a stop value. Executed on the fake.
  - S3 (verification-gap, fix-in-this-PR): three rules have no killing row: the leaf-read batching (MA102a), the stage set of tree objects and fetched leaves (the S4b boundary, A-S4a-1), and the carry rule. Each mutant survives all four pull suites.
- Everything else I checked holds: the pre-commit write path, the inlay lock, the key-set check, untrusted-data mappings, the decision read, A-1, the low-space ask, the S4a/S4b boundary (no hold, no commit, no replacing write), INV-REF, the two S4a-1 leftovers, and .bin/.rtb compatibility ("Contracts checked").
- Required runs, all executed on this snapshot:
  - vitest over src/ts/drive/sync, the store2 rtb suites and the frame suites: 33 files, 1,049 passed, 9 skipped;
  - the S4-RESTORE guards: 119 passed when run with a localStorage file; the plain run fails 51, and the same 51 fail on the S4a-1 tree (host caveat, not S4a-2);
  - `cargo test --lib --locked sync_folder`: 369 passed, 1 ignored;
  - `pnpm check`: 0 errors, 9 warnings.
- Mutants on a scratch mirror: 20 of mine.
  - 16 killed, among them the re-checked kills MA13, MA61, MA25, MA97, MA48c, MA32a, MA38, MA37 and the low-space placement.
  - 4 survive: MA102a (confirming mutants-2) and three new survivors (stage set, carry rule).
- Size (MC-15347): 4,756 added lines (production 1,826, tests 2,930), 0.92 of S4a-2's 5,150. Under the 7,725 trigger, so there is no ask.
- Round count: this is S4a-2's first Gate 2 round. It counts as one substantive [REJECT] round.

## Findings

### S1. SUBSTANTIVE: a parent-kind object above the read cap at a parent position is taken as a leaf, so its subtree escapes the pull

- Classification: defect.
- Follow-up class: blocks-merge (a failed acceptance row: P4 and I12, for a lying root).
- plan-level: yes. Step 1.3 and T3 have no arm for a parent position whose object `read_objects` answers `tooLarge`. Step 1.7's allowed kinds let kind 2 pass at a leaf candidate's position.
- Governing contract:
  - I12: no too-new object before step 2 (P4: "a lying root with a too-new leaf ... refuses newer before any write").
  - I6 and M13: every needed oid is located and read.
  - A-S4a-1 and the PullPrepared shape: "target tree node list"; "S4b reads no folder after step 3".
- Reachable input:
  - A target root whose manifest, or a parent at a `MANIFEST_PARENT_PATHS` position, is a kind-2 object above `READ_OBJECT_CAP` (64 MiB, view.rs:49). Rust answers it `tooLarge` (view.rs:659), and `PACK_CAP` admits objects up to 2 GiB (policy.rs:20).
  - Any pusher holding the folder key can seal one (a lying root, as P4, P12 and P19 assume), and so can a newer writer. An honest current library is unlikely to make one.
- Code:
  - pullTree.ts:257-261: `handleParent` puts a `tooLarge` oid into `leafCandidates`. The comment reads "Too large to be a parent: a leaf at a parent position".
  - syncPull.ts:523: fetched leaves are located with kinds `[KIND_LEAF, KIND_PARENT]`, so a kind-2 answer passes the lie check. Step 1.8 then reads only its 16-byte head through `leaf_head`, and step 3 stages it as a leaf.
  - pullTree.test.ts:269-285 pins this behaviour: "a parent position ... the reader calls too large, is a leaf: it is not walked".
  - d4's deviation 4 flagged it for this gate. d6 did not resolve it.
- Expected: the pull stops before `pull_begin` with nothing written, or it walks the object and its children (located, frame-checked, staged).
- Observed (executed; scratch row on the fake, the reader answering `tooLarge` for a 1,172-byte shard, the pull's cap set just below it):
  - the pull returns `prepared`, and `pullBegin` is in the log;
  - the shard is listed as a leaf, not a tree object;
  - 0 of its 3 children are in `PullPrepared.leaves`;
  - a child tampered to a too-new frame (`fmt + 1`) does not stop the pull.
  - With the manifest itself answered `tooLarge`, the same path drops every unit of the target (by reading; not run).
- Affected scope:
  - I12 for every leaf under such a parent.
  - S4b's commit input. S4b cannot fetch the missing children and would commit an incomplete tree or fail.
  - Nothing local is overwritten in S4a: additive writes only.
- Closure condition:
  - a kind-2 object at a parent position that the walk cannot read whole either stops before `pull_begin` with nothing written (code chosen by the designer) or is walked from the stage;
  - a kind-1 object above the cap at a parent position stays a header-checked leaf;
  - a row (a kind-2 object at a parent position answered `tooLarge`, with a too-new child) fails on this snapshot and passes after;
  - the pullTree row and the pullTree.ts comment state the new rule.

### S2. SUBSTANTIVE: `pullRun` throws instead of returning a stop when the session cannot open

- Classification: defect.
- Follow-up class: fix-in-this-PR.
- plan-level: no. The S4a/S4b boundary "Run frame" names "the push's shape, syncPush.ts:276-302", and Outcomes lists `busy`, `session-gone` and `io` as stop codes.
- Governing contract: the run frame gives every stop as a value and lets only a crash propagate, as `pushSnapshot` does.
- Reachable input:
  - `sessionOpen` answers `busy` while another run owns the folder (session.rs:465);
  - it answers `io` for an unreadable folder or record (session.rs:467-474), or `not-bound` / `folder-changed`;
  - `unlock`'s slot read can fail with a native code.
- Code:
  - syncPull.ts:173-185 calls `withSyncSession` with no catch;
  - syncPush.ts:276-302 wraps the same call and maps a `SyncNativeError` or `PortableError` to `{kind: 'stopped'}`.
  - `pullPrepare` maps only what is thrown inside the callback.
- Expected: `{kind: 'stopped', stop: {code: 'busy'}}`.
- Observed (executed; scratch row, a session held open on the fake before the run):
  - pull: threw `SyncNativeError: busy`;
  - push, same state: `{"kind":"stopped","stop":{"code":"busy","message":"busy"}}`.
- Affected scope:
  - every `pullRun` caller: S5's Sync run and S7's page;
  - S4b's continuation, which runs inside the same callback.
  - No page caller exists yet (H3:12).
- Closure condition:
  - `pullRun` maps a native or portable error thrown by `withSyncSession` outside the callback to a stop value, as `pushSnapshot` does;
  - a row shows a busy session open answering `stopped`/`busy` with no `pullBegin`.

### S3. SUBSTANTIVE: three rules of steps 1.8 and 3.1 have no killing row

- Classification: verification-gap.
- Follow-up class: fix-in-this-PR (rows only).
- plan-level: (a) no (MA102, S4a-NET); (b) and (c) yes (Required tests: P1 names only "the replacing items staged", and no row or mutant covers the tree and leaf stage set or the carry rule).
- Governing contracts:
  - N15: "The pull's own `readObjects` calls batch at the same constant".
  - The plan's Mutants footer: "A survivor needs a written equivalence argument".
  - A-S4a-1 and step 3.1: the stage holds the target's tree objects and non-carried leaves, and S4b reads no folder after step 3.
  - The PullPrepared shape: leaves "carried ... or staged by oid".
- Observed (executed; all four pull suites, 207 tests, green under each edit):
  - (a) MA102a (`readEach` sends its whole list in one request) SURVIVES. `checkLeaves` passes every fetched leaf at or below the cap to `readEach`. S4a-NET's 1,025 objects are additive assets, read through `plainOf`, which caps its own window, so the leaf path is never exercised past 512. A regression would make a join with more than 65,536 such leaves fail `bad-request`, then `internal`. mutants-2 reports the same survivor.
  - (b) MY16 (`stagePlan` drops the fetched leaves) and MY17 (it drops the tree objects) both SURVIVE. The S4a-LOWSPACE row derives its expected estimate from the stage map the pull itself filled, so it follows the mutant.
  - (c) MY19 (every leaf treated as fetched, never carried) SURVIVES. No row asserts a carried leaf.
- Affected scope: the S4a/S4b handoff. A regression in what step 3 stages or carries passes every S4a suite and surfaces only in S4b.
- Closure condition:
  - (a) a row with at least 513 fetched leaves at or below the cap asserts that no `readObjects` request carries more than 512 oids and that every leaf is judged. MA102a fails it.
  - (b) P1, or a new row, asserts that the stage holds every tree object and every fetched leaf and that `PullPrepared.leaves` marks them staged. MY16 and MY17 fail it.
  - (c) a fast-forward row (S4a-PUSHAFTERPULL's world) asserts that the unchanged leaves are carried with their tail and are neither located nor staged. MY19 fails it.

### E1. EDITORIAL: plan statements the source contradicts, and d6's amendment requests, are not yet recorded

- S4a-REQ and T2's `damaged` arm:
  - `classifyRoot` refuses a manifest `req` that is not a list of strings (snapshotRoot.ts:223), so the root is damaged and the pull stops `order` before step 1.2;
  - MA46 is equivalent, and the row pins `order` (d6 deviation 2; verified).
- T5 `unstable`, S4a-BUILDSTOP's second `RebuildSignal` arm and MA87's second half: `RebuildSignal` is thrown only by `Sealer.rot` (syncPush.ts:696-699), and the pull seals nothing (d6 deviation 3; verified).
- The `oneClassEach` call-site net is unreachable, since `parseBucketBody` refuses repeated keys (mutants-2). The function itself is killed.
- d6 deviations 1, 4 and 5 are plan amendments:
  - `PullDeps extends PushDeps`;
  - a local `decisionBaseOf` in place of `baseOfRead`;
  - `noteAndSettle` and `platform` injected as deps.
- Closure: the plan, or the stage handoff, records each.

### E2. EDITORIAL: the module doc of syncPull.ts misstates the close rule

- syncPull.ts:42-43 says "`declined` and the key-set stop close the session with `discard` (T0); every other stop closes it ordinarily".
- `closesWithDiscard` (syncPull.ts:188-193) also discards on `newer`, as T0 requires.
- Closure: name `newer` in the module doc.

### E3. EDITORIAL: hand-back table entries

- d6 marks S4a-CRASH met with K2, K3, K6 and K9. The plan row names K2, K6, K9 and K10, and no K10 crash-point row exists. K10's state, an item durable in `replacing`, is asserted by other rows.
- d6's table does not carry d4's open deviation 4 (see S1).
- S4a-NET's title claims MA102, but MA102a survives (see S3a).
- Closure: correct the table, or add the K10 row.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- A1. `decisionBaseOf` copies `baseOfRead`, and no test checks that they agree. S4b's `checkAuthoritativeBase` compares against a seq this copy produced. A parity row under `vi.mock` of rtbRestoreHold's page imports (as backupRouter.svelte.test.ts does) removes the drift risk.
- A2. The TS `READ_OBJECT_CAP` copy (syncPull.ts:47) is not pinned to Rust's (view.rs:49) by `rust.s4a.limits`. A drift makes `read_objects` answer `tooLarge` for an object the page thinks it can read (`internal`).
- A3. `locateAll` trusts the reply count. Every other reader in the file checks count and oid. The wrapper guarantees both today, but a missing entry would skip the kind and size check for that oid.
- A4. `probeTargetKeys` throws `RangeError` on a length mismatch, which escapes as an exception rather than T11's `internal` stop (unreachable through the wrapper).
- A5. `guardFor` turns a `TypeError` or `RangeError` in step 3 into `io` naming the ref, while `ioOf` rethrows them. A programming error in step 3 is then reported as a store failure.
- A6. Omitted plan items use the key `omit:<ref>` as the plan says, and carry no omitted kind. An inlay ref and a side ref with one name would share a key. Carrying the kind would help S4b.
- A7. The TS consumer's `family()` non-empty check has no row of its own; Rust has three `should_panic` rows. This is G2-2's A5, carried.
- A8. The walk keeps every bucket plaintext until it ends, although buckets are named only by the root. It could drop each one after the first frontier.
- A9. A key within the host's path limit whose last segment is shorter than the writer temp name (`risu-write-<16 hex>.tmp`) can fail its step-3 write after `pull_begin`. Keys near 4 KiB only. A known-limitation candidate beside Risks "Key-set residues".
- A10. The large-inlay head loop re-concatenates the whole prefix for every piece, which is quadratic in a very large meta.

## Rebuttals from the previous round

None: this is S4a-2's first Gate 2 round.

## Accepted limitations checked (no finding)

- Risks "Key-set residues" 1-7:
  - residue 1 is B7, pinned by S4a-WRITEFAIL;
  - the probe answers the volume's own lookup (Open items reading);
  - every residue's invariant holds in pullClasses.ts, and no reopen trigger fired.
- F12 and D:837: additive keys can be swept after a reload. `noteAndSettle` runs before `has` (MY5 killed).
- G1a F6: a large inlay's body is held whole in a Blob (syncPull.ts:911-941), as planned.
- Step 3.2(b) applies to literal keys only. A hash-named key whose `finish` kept another writer's value is not re-hashed (syncPull.ts:820-822), as planned.
- `bad` is persisted only at an ordinary close (K0b). The discard closes are exactly `newer`, `damaged`/`key` and `declined`.

## Hand-back checklist against the diff (MC-329)

| d4-d6 entry | diff |
|---|---|
| d4 API, `buildLocal`/`localOidOf` refactor, no behaviour change | matches. `buildAll` is renamed. `hashLiteral` maps `PUT_TOO_LARGE`/other to the same reasons. Inlays go through `localOidOf` with the same size; S3 suites green |
| d4 `frameHeaderStatus`, `decodeInlayHead` (structure only) | matches. Both decoders return the same results (old and new source compared; frame, golden and inlay suites green) |
| d4 deviation 4 (`tooLarge` at a parent position is a leaf) | open: S1 |
| d5 key-set, classes, A-1 | matches source; MA51-MA59, MA65, MA67, MA71 and MA105 were killed in mutants-2. I re-checked MA38 (killed) and MY20, pre.omitted sides (killed) |
| d6 S4a-EARLY, -LOWSPACE, -MISS, -DAMAGED, -TOONEW, -FRAME, -BASEREAD, -DECIDE, -KEYS/-KEYSET/-KEYFOLDER, -HASHBIND/-BIND/-SIZEKIND, -SIDEIDS/-A1C6, -LEGACY, -NOTE/-ORDER, -INLAY, -BIG, -NESTED, -LITERAL/-SPLIT/-NOMIX, -MOVEASSET, -INVREF, -UNREF/-HASHRULE, -PRECHECK, -WRITEFAIL, -GRANTS, -PUSHAFTERPULL, -E2 | rows present (test list read). My kills on them: MA13, MA61, MA25, M26 (note order), MA97, M95a, MA48c, the inlay lock, MA32a, MA38, MA37, the inlay re-check, MA28 placement |
| d6 S4a-REQ "partly", S4a-BUILDSTOP "partly" | matches source (E1) |
| d6 S4a-NET "partly" | matches; the gap is S3a |
| d6 S4a-CRASH met (K2, K3, K6, K9) | the plan names K10 (E3) |
| d6 S4-RESTORE "met with a host caveat" | reproduced: plain 51 failures here and on the S4a-1 tree; 119 passed with `--localstorage-file`, `--no-file-parallelism` |
| d6 leftovers: renames, non-empty families | matches. The six `cannot` names are now `cannot-hold` (pull.rs doc, tests_pull.rs doc and name, three syncNativePull.test.ts places). The Rust consumer asserts every family non-empty, with three `should_panic` rows; TS `family()` is in place (its own row: A7) |
| d6 verification: 607 sync tests / 1,049 with store2; cargo 369; check 0 errors | reproduced (1,049 passed in the combined run; cargo 369; check 0 errors) |
| line endings | every touched file is LF with 0 CR, at HEAD and now |

## Contracts checked, with their failure scenarios (execution or reading as marked)

- **Pre-commit write path.**
  - Failure scenario: a write replaces a key present at its write, or lands before the pending pull.
  - Holds:
    - `writeAssets` and `writeInlays` take only `additive` items (syncPull.ts:789, :858).
    - `noteAndSettle` precedes `has` (MY5 killed). `has` rejection maps to `io` naming the key. A present key is re-classified by the step-1.6 rule (hash-named by a fresh listing size, literal by `localOidOf`).
    - The writer opens in `dirOf(key)` (MY13 killed). Every failure before `finish` resolves aborts it (MY6 killed); `abort` never rejects (contract.ts).
    - `finish` keeps an existing value (contract.ts), and the literal post-write hash moves a raced key (MY1 = MA13 killed).
    - `pull_begin` precedes the first stage and write (MA11 killed in mutants-2).
  - Exception: S1's subtree.
- **Moved-to-replacing.**
  - Failure scenario: an append before its envelope is staged, or a lost append.
  - Holds: `move` stages, then appends (MY2 = MA61 killed). Classified replacing items are appended only after `stage(stageOids)` returns (MY11 killed). Each append is one awaited native durable write (N4).
- **Inlays.**
  - Failure scenario: a write outside the lock or over a present meta.
  - Holds:
    - `has(meta)` and the write sit inside `withInlayLock(id)` (MY9 and MY14 killed);
    - a legacy-only id is never additive;
    - the move is staged after the lock is released;
    - `meta.id === id` and the canonical head are checked for both sizes (MA6 and MA34b killed in mutants-2);
    - `writeAppInlay` gets `{...fields, data: Blob}` and `textRepr` as the rtbRestoreCopy precedent.
- **Untrusted folder data.**
  - Failure scenario: a lying bucket or frame steers a write, or a too-new object passes.
  - Holds:
    - reply oid by position in every reader;
    - frame `too-new` maps to `newer` with discard and `damaged` maps to `invalid`, for parents, small leaves and heads;
    - kind and size from `locate` (MA7 killed);
    - hash-name binding (MY12 = MA38 killed);
    - the stage plaintext length is bound by the HKDF header over `plain_len` and the last-chunk nonce (stage.rs:113-125), so a stage read cannot run past `plainLen`.
  - Exception: S1.
- **Key-set check (MC-15342 to MC-15346).**
  - Failure scenario: an unholdable, folded, file-folder or folder-probe key admitted.
  - Holds:
    - `probeKeyViolation` covers `assets/`, `KEY_CAP` and the create rule;
    - `foldKey` is `normalize('NFC').toLowerCase()` over the whole key;
    - rule 4 names pairs with at least one target key;
    - the probe set is the target keys that pass rule 1 and are not listed;
    - `cannot-hold` gives reason `store` and `folder` gives reason `folder`;
    - entries are collected and sorted; the count is the entry count; the stop closes with discard (MY8 killed).
- **Decision-time read and A-1.**
  - Failure scenario: `pre.baseSeq` taken after the build, or omitted values from the filtered build.
  - Holds: `decisionBaseOf` runs before `buildLocal` and maps exactly as `baseOfRead` (rtbRestoreHold.ts:130-145; A1). `preOmittedOf` reads the full listing and `deps.inlays.ids()` (MY20 killed; MA16 and MA44 killed in mutants-2).
- **Low-space ask (MC-15340).**
  - Failure scenario: a write before the answer, or Cancel leaving state.
  - Holds:
    - the estimate is the additive bytes plus 32 bytes and `len` per staged oid;
    - `free` is the smaller known value;
    - the ask comes after every refusal and before `pull_begin` (MY15 killed);
    - Cancel returns `declined` with discard and nothing written (MY3 = MA25 killed);
    - `Math.max` is killed (MY10).
- **S4a/S4b boundary.**
  - Failure scenario: a hold, a commit or a replacing write in S4a, or a plan S4b cannot use.
  - Holds: no hold, no commit, no `store.write` or `delete`, no side store (grep, and S4-GRANTS).
  - Exceptions: the run frame (S2), and the plan's subtree and stage set (S1, S3).
- **INV-REF.**
  - Failure scenario: an oid used as a ref's identity.
  - Holds:
    - classes, plan items, moves and appends are per ref;
    - `located`, `stagedOids` and the read window are keyed by oid only as fetch, stage and presence keys;
    - buckets are parsed per reference (MA41 killed in mutants-2);
    - two refs sharing an oid are written separately (MA64 killed).
  - Advisory: A6.
- **S4a-1 leftovers.**
  - Failure scenario: a stale `cannot` name, or a consumer passing over an empty family.
  - Holds: the renames are complete, and the Rust consumer fails on an empty or missing family (three `should_panic` rows, which run in the 369).
- **.bin and .rtb compatibility.**
  - Failure scenario: a format change through frame.ts.
  - Holds:
    - `frameHeaderStatus` returns the same objects `decodeFrame` returned;
    - no rtb, bin or zip64 module imports the new modules (grep: only `buildLocalHeader`, unrelated);
    - rtb, frame and golden-vector suites green; S4-RESTORE guards green with the localStorage flag.

## Evidence

All runs were on this Linux host (node v26.15.1, vitest 4.1.12, rustc from the worktree's toolchain) against the snapshot above. Logs are under /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2s2r1/.

1. `node node_modules/vitest/vitest.mjs run src/ts/drive/sync src/ts/storage/tests/store2/rtb src/ts/storage/tests/store2/formatFrame.test.ts formatGoldenVectors.test.ts formatRefCodec.test.ts`: 33 files, 1,049 passed, 9 skipped; exit 0 (vitest-sync.txt).
2. S4-RESTORE guards (`src/ts/drive/tests/restoreClears*` x6 and `rtbRestoreInstall.svelte.test.ts`):
   - plain: 7 files failed, 51 tests (`localStorage` undefined: "Cannot read properties of undefined (reading 'getItem')", "the preparation ended ended");
   - with `NODE_OPTIONS=--localstorage-file=<scratch> --no-file-parallelism`: 7 files, 119 passed;
   - the plain run on a copy with every S4a-2 file reverted to HEAD (3efe3952e) and the new files absent: the same 51 failures.
   - Logs: vitest-restore-plain.txt, vitest-restore-ls.txt, vitest-restore-base-plain.txt.
3. `cd src-tauri && cargo test --lib --locked sync_folder`: `test result: ok. 369 passed; 0 failed; 1 ignored` (cargo-sync.txt).
4. `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: `COMPLETED 12385 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`; exit 0 (check.txt).
5. Mutants (tools/mut.py, tools/mut2.py):
   - Setup:
     - each mutant is one exact-string edit with a match count of 1 asserted, applied to the scratch mirror and restored from the worktree;
     - baseline in the mirror: 4 files, 207 passed;
     - run set: syncPullRows, syncPull, pullClasses and pullTree tests;
     - the mirror's src equals the worktree's after the runs, apart from my scratch test file.
   - KILLED:
     - MY1 MA13 (post-write hash skipped);
     - MY2 MA61 (append before stage);
     - MY3 MA25 (Cancel as Continue);
     - MY5 (note after `has`);
     - MY6 MA97 (no abort);
     - MY7 M95a (no asset re-check);
     - MY8 MA48c (key stop closes ordinarily);
     - MY9 (no inlay lock);
     - MY10 MA32a (`Math.max`);
     - MY11 (classified replacing appended before the stage);
     - MY12 MA38;
     - MY13 MA37;
     - MY14 (inlay re-check dropped);
     - MY15 (low-space ask after `pull_begin`);
     - MY18 (additive objects above the cap not staged);
     - MY20 (pre.omitted sides dropped).
   - SURVIVED:
     - MY4 MA102a (`readEach` unbatched);
     - MY16 (fetched leaves not staged);
     - MY17 (tree objects not staged);
     - MY19 (no leaf carried).
   - The first failing rows are in mutants.jsonl and logs/.
6. Scratch rows (mirror only, scratchBigParent.test.ts):
   - S1: the result is `prepared`; the parent is listed as a leaf (true) and not as a tree object; children listed 0 of 3; `pullBegin` is in the log (scratch-bigparent.txt).
   - S2: pull "threw SyncNativeError: busy"; push `{"kind":"stopped","stop":{"code":"busy","message":"busy"}}` (scratch-busy.txt).
7. Source reads (decision-critical, by file:line):
   - syncPull.ts:173-193, :280-306, :368-505, :517-615, :663-948;
   - pullTree.ts:142-302;
   - pullClasses.ts:87-417;
   - syncPush.ts:276-302, :458-469, :491-640, :696-699;
   - syncView.ts:117-205 (the S3 walker fails a `tooLarge` tree object; `readView` keeps the root ok);
   - snapshotRoot.ts:223; rtbRestoreHold.ts:115-145; commitKey.ts:28-43;
   - contract.ts:76-95; tauriFilesStore.ts:253-256, :324-335; inlayStore.ts:118-131, :311-356;
   - stage.rs:100-125, :200-230; view.rs:49-51, :659; policy.rs:20; session.rs:436-475.
8. Line endings: CR counts are 0 at HEAD and now for all 10 tracked files, and 0 in the 7 new files.

## Size (MC-15347)

- `git diff --shortstat -- src src-tauri`: 10 files, +269 / -73.
  - Production: +116 / -42 (pull.rs 1/1, inlayPlain.ts 32/17, syncPush.ts 57/15, frame.ts 26/9).
  - Tests: +153 / -31.
- `wc -l` of the untracked files:
  - production: pullClasses.ts 417, pullTree.ts 344, syncPull.ts 949 (1,710);
  - tests: pullClasses.test.ts 550, pullTree.test.ts 286, syncPull.test.ts 219, syncPullRows.test.ts 1,722 (2,777).
- Added lines:
  - production 1,826;
  - tests 2,930;
  - 4,756 in all, 0.92 of the ruled 5,150 (the bottom-up was production 2,070 and tests 3,585).
- The 7,725 trigger is not reached, so there is no ask.

## Artifacts (outside the repository)

The artifacts are under /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/g2s2r1/:

- Tree checks:
  - tree-before.sha256 and tree-after.sha256 (identical);
  - status-before.txt and status-after.txt.
- Run logs:
  - vitest-sync.txt, cargo-sync.txt, check.txt;
  - vitest-restore-plain.txt, vitest-restore-ls.txt, vitest-restore-base-plain.txt;
  - mut-baseline.txt, mutants.jsonl, logs/MY*.txt;
  - scratch-bigparent.txt, scratch-busy.txt.
- Tools: tools/mut.py and tools/mut2.py.
- Trees:
  - mirror/: the scratch copy with node_modules symlinked to the worktree's; it holds src/ts/drive/sync/tests/scratchBigParent.test.ts;
  - base2/: the HEAD-reverted copy;
  - base-head/ and base.tar: an unused first attempt;
  - ls.sqlite*: the localStorage file.
- No repository file other than this report was written. No git or index write was made. No Rust mutant was built.
