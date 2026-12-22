[REJECT]

# Gate 2 round 3 (S3b of #410, #2582): put_assets answer identity remediation, opus-reviewer, dispatch sync3-gate2-d

## Summary

- **Snapshot.** Worktree `C:\Projects\RisuAI\.claude\worktrees\sync3`, branch `claude/sync3`, HEAD 99dc18d68 (S3a), plus the uncommitted S3b diff: 36 files, +13052/-28. The diff and the `git status` count (51) were the same at the start and the end of this review.
- **What fix4 changed.** Against the round-2 snapshot (the hash-identical sync3-g2c scratch copy), fix4 changed exactly 6 files: `push.rs`, `tests_push.rs`, `syncNative.ts`, `syncPush.ts`, `syncNativeFake.ts` and `syncPushRows.test.ts`.
- **Changed critical contract.** How the page binds each asset key to the oid a persisted, write-once root names for it. D4.7 (abandoned-pack re-send), DESIGN 0.3 step 1 ("the root carries the new value" of the item that changed) and I2/I3 (the root is write-once; the base advances after verify).
- **G2C-1 is CLOSED.** The wire format is exact on both sides, and the owner rule settles a request only from its own answer. I re-ran the G2C-1 scenario with owner-tagged answers and it passes. The old oid-equality rule, re-inserted as a mutant, is killed by the new repository test. Rust's "own answer last" invariant holds on every path, by source reading of `pack.rs` `rollback` and push.rs `put_asset`, `settle` and `open_object`.
- **New blocking finding G2D-1.** The key→oid binding is still wrong on one path:
  - `Sealer.outcomes` and the final-entry lookup are keyed by the **planned oid**.
  - `build.held` keeps **one** source per planned oid.
  - When several refs share a planned oid and the one source that is read changes before its seal, **every** ref sharing that oid is given the new oid.
  - I reproduced two cases by execution:
    1. Two literal asset keys with identical bytes.
    2. More important: all empty synced sides share one oid. On a first push, one vectors record written during the push makes all 7 side entries (iris, google-search credentials, hypa-vector, plugin-safe, plugin-safe-ls, mcp-tool-calls, chromemory-vectors) name the chromemory-vectors body.
  - In both cases the push publishes, verify passes and the base advances.
  - The defect existed before fix4. It is not a regression, but it is a silent data-integrity defect (MC-12900), and the brief asks for exactly this check: no key bound to an oid by oid equality, including duplicate-content keys.
- **Round count.** This is the third consecutive substantive [REJECT] on S3b (round 1 Blocker A, round 2 G2C-1, round 3 G2D-1). Per AGENTS.md / gates, **advisor escalation is required before a fourth revision**.
- **Required runs, all on the worktree:**
  - `cargo test --lib --locked sync_folder`: 289 passed.
  - vitest on `src/ts/drive/sync`: 18 files, 281 passed.
  - `pnpm check`: 0 errors, 9 pre-existing warnings.

## Findings

### G2D-1. SUBSTANTIVE: refs that share a planned oid all take the re-sealed oid of the one source that was read

- **Classification:** defect. It predates fix4. The answer-matching mechanism (Blocker A / G2C-1) is closed; this is a separate mechanism on the same contract. The round count continues.
- **Follow-up:** fix-in-this-PR. It is also blocks-merge: silent wrong content in a persisted, write-once root adopted as base.
- **Plan-level:** no. DESIGN 0.3 step 1 and PLAN-S3 step 6 speak of the item whose source changed. The implementation applies the outcome to every item with the same planned oid.
- **Governing contract:**
  - A bucket entry (asset key) or side-map entry (side id) names the oid of **its own** bytes.
  - DESIGN 0.3 step 1: on a seal-time mismatch, "the root carries the new value" for that item.
  - I2/I3: the root is write-once, verify passes, and the base advances.
- **Mechanism (traced in syncPush.ts):**
  1. In the build, `held.set(text(item.oid), …)` for assets and `held.set(text(built.oid), …)` for sides keep one `HeldObject` per planned oid. The **last** ref with that oid wins as the source that is read at seal.
  2. In `Sealer.settleAsset` (and `settle` for memory kinds), `outcomes.set(text(item.oid), { status: 'ok', oid: <re-hashed oid> })` is keyed by the planned oid.
  3. In `publishBuild`, `outcomeOf(item.oid)` is looked up for **every** `build.assets` item and every side. Every ref with that planned oid therefore takes the new oid, even though its own bytes never changed. The object for the old planned oid may never be sealed at all.
  4. `rehashedSize` then re-hashes the other key's own file, so the entry also carries a size that does not match the oid.
- **Reachable states:**
  - (a) Two literal (non-hash-named) asset keys with identical bytes, where the key `held` kept is rewritten between the hash pass and its seal.
  - (b) Any synced side whose body equals another's. Every **empty** side has body length 0, so all empty sides share `oidOf(kId, KIND_SIDE, ∅)`. When that oid is not in R (a first push, or a join publish), the last empty side in `SYNCED_SIDE_IDS` order is the one read at seal. If it receives its first record between the build and its seal, every other empty side is bound to that body.
    - With the default fixture, that side is `side.chromemory-vectors`.
    - The ChroMemory engine writes those vectors while chatting, and other stores (mcp-tool-calls, plugin-safe) can be last-empty for other users.
    - No fault injection is needed. The design explicitly expects sources to change during a push (S3-HASHALL rows).
  - (c) Traced, not executed: a literal key whose bytes equal a hash-named key's bytes shares that oid. If `held` kept the literal key and it changes, the hash-named key is bound to bytes that disagree with its name.
- **Expected:**
  - The changed ref carries its new oid.
  - Every other ref sharing the planned oid keeps the planned oid, and that object is sealed (from one of those refs' own sources).
- **Observed (executed, scratch copy, current snapshot):**
  - `probe\zzG2dDup.test.ts`: `assets/dup-a`, unchanged on disk, is named `oid(NEW)`, the edited bytes of `assets/dup-b`. Expected `oid(SAME)`. The test FAILS; log `dup1.txt`. The control variant, where the unread key changes, passes.
  - `probe\zzG2dSide.test.ts`: after one vectors record is added just after `pushBegin`, `root.side` names the same 96-byte object (`tqaca9a4…`) for all 7 side ids. Expected: the 6 still-empty sides name the empty oid (`ot8sdkma…`). The test FAILS; log `side1.txt`. The push published and verified.
- **Consequence:**
  - A puller (S4) or a restore from this root would write the vectors records into iris, google-search credentials, hypa-vector, plugin-safe, plugin-safe-ls and mcp-tool-calls. For assets, it would write another key's bytes under a key.
  - The next push rebuilds each side from its own store and corrects the folder, but a puller between the two pushes takes the wrong content.
  - This is the same outcome class as G2C-1, and more reachable.
- **Closure condition:**
  - Each ref's final oid comes from an outcome that belongs to that ref, not to its planned oid.
  - When a shared planned oid is not sealed because its read source changed, it is still sealed from another ref that holds those bytes. Otherwise those refs are handled per DESIGN 0.3 step 2 (carry or omit) on their own evidence.
  - Two possible fixes (the owning session decides):
    - Key outcomes by ref, and re-queue the planned oid with the next same-oid source when the read one changes.
    - Simpler: when a re-seal yields an oid other than the planned one, mark only that source's ref, and re-queue the planned oid from another ref that shares it.
  - Repository tests that fail on the current code and pass after the fix, covering:
    - the empty-sides case (the side probe above);
    - the duplicate literal asset case.
  - The existing D4.7 / S3-HASHALL tests stay green.

### E-1. EDITORIAL: the put_assets owner encoding is not pinned in either direction

- **Rust.** Mutant R1 (`to_be_bytes`) SURVIVED. The only wire test checks owner 0, which is the same in both byte orders.
- **TS.** Mutant T1 (`getUint32(at, false)` in `decodeAssetPuts`) SURVIVED. `decodeAssetPuts` has no test, because the fake returns decoded answers.
- **Not blocking.** By source both sides use u32 little-endian (push.rs `encode_asset_puts`, syncNative.ts `decodeAssetPuts`; `view()` honours `byteOffset`). A one-sided endian break gives owner 1 → 16777216, which the TS guard turns into a loud `internal` stop.
- **Suggestion.**
  - Add a Rust wire assertion with an owner other than 0 and a `HELD_OWNER` entry, for example the two-request call of `s3_owner_every_request…` through `run_put_assets`.
  - Add a TS `decodeAssetPuts` vector test.

### E-2. EDITORIAL: the "held answer that is not RETURNED" throw is not what the test catches

- Mutant T5 (throw removed) SURVIVED.
- The test case appends a held OK answer on **every** put call. Without the throw, `release` re-queues item 0, and the run stops `internal` from the `MAX_SEAL_ROUNDS` cap instead, so the test passes either way.
- **Suggestion:** bend only the first call, or assert the stop message.

### E-3. EDITORIAL: a missing space in a doc comment

push.rs: the `encode_hashes` doc comment now reads `` `hash_assets`:`status u8 | ...` `` with no space after the colon. The fix4 diff removed it.

### Carried from round 2 (unchanged; editorial)

- E-1 (fix2 verify-memory wording), E-3 (untested `stopped_by` call sites in recover/repair, equivalent today), E-4 (PastEof arm), E-5 (LF-only `syncRecovery.test.ts`; zero-byte `session.rs`/`view.rs` at the worktree root, still present and untracked; do not stage them), E-6 (sampling covers every non-tree kind) and E-7: not addressed by fix4 (the fix4 report says so). They remain editorial.

## Round-2 finding G2C-1: status

| Item | Status | Evidence (executed unless noted) |
|---|---|---|
| G2C-1 reproduction gives no wrong key→oid map | CLOSED | Round-2 reproducer adapted to owner-tagged answers (`probe\zzG2cReproOwned.test.ts`): PASSES on the current code (`g2c-repro-now.txt`). On the pre-fix code the same scenario FAILED in round 2 (sync3-g2c `repro1.txt`). The repository test `a literal asset whose re-hashed oid equals ... (G2C-1)` cannot compile against the pre-fix code (no `owned`/`held`), so its red run is shown by mutant T6. |
| Wire format parsed exactly | CONFIRMED by source | Rust: `owner u32le, status u8, oid[32]` (`encode_asset_puts`). TS: width 37, `getUint32(at, true)`, status at +4, oid at +5..+37, length checked against whole entries. `HELD_OWNER` is u32::MAX on both sides (0xffffffff). |
| No positional or oid-equality assignment in `Sealer.assets` | CONFIRMED (source + mutants) | A request is settled only by `batch[result.owner]`. Held answers only release. Owner out of range, repeated, or missing throws `internal`. Owned RETURNED re-queues the request, and its oid is ignored. |
| Rust "own answer last" invariant | CONFIRMED by source | `pack.rs` `rollback` builds `returned` as the entries plus the current oid last. `begin_object` never yields `Abandoned`. Every `put_asset` path returns a single result or `returned_results(...)` with the current oid last. `put_assets` puts the owner on `at == last`. |
| Back-to-back abandoned packs | COVERED | Test "two abandoned packs back to back…"; kills T2, T7, T8. |
| Inlay abandonment returning asset keys | COVERED | Test "an abandonment answered inside the inlay put…" (`settle` → `takeSealed` → `assetRetry` → `drain`); passes. |
| Duplicate-content keys sealed in one pack, then abandoned | COVERED for release | Test "two keys sealed under one oid…": both are re-sent, and T2 kills it. The **binding** of duplicate-content refs is wrong on another path: G2D-1. |
| Pack abandoned after a finished pack | COVERED | G2C-1 test; kills T6. |
| fix4 rebuttal-like note "takeSealed last-only is equivalent" | ACCEPTED | Same oid means same bytes, so re-sending one object restores the content. Over-release through a stale entry from a finished pack only re-seals extra copies. |

## Remediation diff checked for new defects (critical contracts)

- **Durability and commit order: unchanged.** The fix4 diff touches only `put_assets`, `encode_asset_puts` and `run_put_assets` in push.rs, plus `AssetPut`/`HELD_OWNER`. No record write, pack publish, verify or advance path changed.
- **Key hygiene: unchanged.** No key material is in the new reply. The TS change touches no keys.
- **Bounded rounds: unchanged.** `MAX_SEAL_ROUNDS` still caps both `assets` and `drain`. `u32::try_from(ordinal)` runs after the seal, but it is unreachable: requests are bounded by `ASSET_PUT_BATCH` and the body size.
- **`put_objects` / streamed puts still match by oid.** Accepted by design (fix4 report): a memory frame's oid fixes its content, and no positional inference was added.

## Rebuttals from the previous round

- No formal rebuttals.
- fix4's statement that the G2C-1 repository test was not shown failing on the pre-fix code: ACCEPTED as a limitation of that test. The equivalent round-2 reproducer failed on the pre-fix code, and mutant T6 shows the new test catches the old rule.

## Simpler path (advisory)

The G2C-1 / G2D-1 class comes from one structural choice: the push uses the planned oid as the identity of both "what to seal" and "what each ref ends up naming".

A bounded change would separate the two, and would also give the escalation a smaller mechanism to judge:
- Keep sealing deduped by oid.
- Track outcomes per ref: asset key, inlay id, side id.
- Treat "the source read for this oid changed" as an event that re-queues the oid from the next ref still holding it.

## Maintainer questions

None.

## Non-blocking improvements

- E-1, E-2 tests.
- Lead, NOT verified: repair mode (`sealer.assets(ofKind(KIND_ASSET))`, then counting `missing` as repaired when the outcome is `ok`) may count a literal asset re-sealed under a new oid as a repair of the damaged planned oid. Worth a look when G2D-1 is fixed, because it is the same planned-oid-keyed outcome.

## Evidence

All runs were executed by me on 2026-12-22 on Windows 11. Node runs used vitest via `node node_modules/vitest/vitest.mjs` with `NODE_OPTIONS=--max-old-space-size=8192`, and cargo ran with `--locked`.

1. **Rust suite (worktree).** `cargo test --lib --locked sync_folder` in `src-tauri`: `289 passed; 0 failed; 1499 filtered out`, exit 0. Log: `cargo-test.txt`.
2. **TS suite (worktree).** `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 18 files, 281 passed, exit 0. Log: `vitest.txt`.
3. **pnpm check (worktree).** `COMPLETED 12281 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0. The warnings are the pre-existing tsconfig "would overwrite input file" ones. Log: `pnpm-check.txt`.
4. **Scratch copy** `%TEMP%\sync3-g2d\wt`:
   - A robocopy of the worktree without node_modules, .git, .claude, Agents, docs, theme-packs or the src-tauri target/gen dirs.
   - `src-tauri\gen` is taken from the round-2 scratch copy.
   - `node_modules` is a junction to the main checkout.
   - All 37 files under `src/ts/drive/sync` and all files in `src-tauri/src/sync_folder` are hash-identical to the worktree (checked before the mutants).
5. **fix4 scope.** I compared hashes and ran `git diff --no-index --ignore-cr-at-eol` between the round-2 scratch (`%TEMP%\sync3-g2c\wt`) and the worktree. Changed: exactly the 6 files listed in the Summary. Diffs: `fix4-push-rs.diff`, `fix4-syncPush.diff`, `fix4-syncNative.diff`.
6. **TS mutants** (`mut.py ts`, log `mut-ts.txt`):
   - Each mutant was applied to exactly one occurrence, the suite run, then restored byte for byte with a SHA-256 assert.
   - Baseline: 281 passed.
   - KILLED: T2 (held not released), T3 (repeated owner accepted), T4 (unanswered accepted), T6 (the old oid-equality rule), T7 (owned RETURNED dropped), T8 (owner ignored, positional).
   - SURVIVED: T1 (decode big-endian, E-1) and T5 (held non-RETURNED throw removed, E-2).
7. **Rust mutants** (`mut.py rs`, `CARGO_TARGET_DIR=%TEMP%\sync3-g2c\target`, log `mut-rs.txt`):
   - Baseline: 289 passed.
   - KILLED: R2 (owner on the first answer of a group) and R3 (every answer owned), both by `s3_owner_an_abandoned_pack_answers_its_held_objects_unowned_and_the_request_itself_last`.
   - SURVIVED: R1 (encode big-endian, E-1).
8. **Probes** (copied into the scratch tests dir, run, then removed before the mutant runs):
   - `zzG2cReproOwned.test.ts` PASSES (`g2c-repro-now.txt`).
   - `zzG2dDup.test.ts`: 1 failed, 1 passed (`dup1.txt`).
   - `zzG2dSide.test.ts`: FAILS (`side1.txt`).
   - The fake's `putAsset` mirrors Rust `put_asset` (first seal, mismatch, re-hash, second seal). G2D-1 is pure page logic downstream of a correct `[OK new-oid]` answer, so the fake is faithful for it.
9. **Worktree state.** No repository file was modified. The only git operations were reads (`status`, `diff`, `diff --no-index`, `log`). `git status --short` gave 51 entries and `git diff --stat` gave 36 files, +13052/-28, at the start and the end.

## Artifacts (all under C:\Users\yor42\AppData\Local\Temp\sync3-g2d\)

- `result.md` (this file)
- `wt\`: scratch copy; `node_modules` is a junction to the main checkout. Remove only the junction link, never recursively through it.
- `mut.py`, `mut-ts.txt`, `mut-rs.txt`, `mut-ts-console.txt`, `mut-rs-console.txt`
- `probe\zzG2dDup.test.ts`, `probe\zzG2dSide.test.ts`, `probe\zzG2cReproOwned.test.ts`, `dup1.txt`, `side1.txt`, `g2c-repro-now.txt`
- `fix4-push-rs.diff`, `fix4-syncPush.diff`, `fix4-syncNative.diff`
- `cargo-test.txt`, `vitest.txt`, `pnpm-check.txt`
- Shared with round 2: `%TEMP%\sync3-g2c\target` (cargo target reused for the Rust mutants).
