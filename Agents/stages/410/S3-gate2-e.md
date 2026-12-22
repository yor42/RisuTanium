[EDITORIAL]

# Gate 2 round 4 (S3b of #410, #2582): per-ref identity correction, opus-reviewer, dispatch sync3-gate2-e

## Summary

- **Snapshot.** Worktree `C:\Projects\RisuAI\.claude\worktrees\sync3`, branch `claude/sync3`, HEAD 99dc18d68 (S3a) plus the uncommitted S3b diff: 36 files, +13479/-28; `git status --short` 54 entries (the extra entries against round 3 are untracked `Agents/stages/410/*` reports). `syncPush.ts` SHA-256 188F96C4693340F8..., `push.rs` AD6AC74C3B3FB13F... (byte-identical to round 3: Rust production code unchanged), `syncNativeFake.ts` 4D528BD899E7821E....
- **fix5 scope (by mtime after the round-3 report, 19:57):** `syncPush.ts`, `syncNativeFake.ts`, `syncPushRows.test.ts`, `syncRecovery.test.ts`, `tests_push.rs`; `push.rs` was touched for a mutant and restored (hash unchanged). Matches the fix5 report.
- **Changed critical contract.** Which oid a write-once, adopted root names for each named slot (asset key, inlay id, side id): INV-REF from the advisor report (a slot is bound to oid X only if X came from its own source or the parent carry, and X is present or sealed in this run and not handed back), DESIGN 0.3 step 1 / I23, I2/I3.
- **The per-ref identity class is CLOSED.** Executed on the current code: 13 scratch probes with a common oracle (entry content hashes to its oid, size equals the stored length, closure stored, base advanced, `root.state` equals the state of the root's own entries) all pass; on the reconstructed round-3 code (hash 118A9191C3FE9EED, equal to the advisor's) 7 of them and 10 of fix5's new repository tests fail. I found no fifth member: the 9 changed sites are per ref, and the 9 "safe" sites still hold (details below). I did **not** find the same shared-cause class again.
- **Accepted limitation** (an unread member of an equal-bytes asset group carries its hash-time value until the next sync): SAFE. No loss, no false state, converges; executed (P1: next run pushes the change, the run after is `unchanged`). EDITORIAL: it must be written down (E-1).
- **Surviving mutants named by fix5** (missing outcome read as ok; bind-without-send removed): both re-run by me and both survive; both are equivalent on the current code (reasoning below). Not findings.
- **Required runs (worktree): all green.** `cargo test --lib --locked sync_folder`: 290 passed, 0 failed. vitest `src/ts/drive/sync src/ts/storage/store2/rtb`: 18 files, 293 passed (the second filter matches no test file; adaptation: `src/ts/storage/tests/store2/rtb`, 7 files, 177 passed). `pnpm check`: 0 errors, 9 pre-existing warnings.
- No SUBSTANTIVE finding. Four EDITORIAL findings plus carried editorials. Round count: this round does not extend the substantive streak.

## Findings

### E-1. EDITORIAL: record the accepted limitation and INV-REF where the next stage reads them

- The advisor asked for a one-page PLAN-S3 addendum (INV-REF, step 6 dedupe-by-oid/outcome-by-ref, step 12 repair, the memory-kind page hash, the limitation, the safe list S1-S9) reviewed before coding. No addendum exists in `PLAN-S3.md` (grep for INV-REF/addendum finds only `S3-advisor-r1.md`, `S3-impl-fix5.md`, `S3-gate2-c.md`). fix5 used `S3-advisor-r1.md` as its spec. This review judged the code against INV-REF directly, so the gap is documentation, not safety.
- Required wording, one line in the PR body (known-limitation) and in `STAGE_HANDOFF.md`: "An asset key that shares its planned oid with another needed asset key, and is not the one Rust reads at seal, is not re-read at seal: the root names its hash-time value (consistent; the object exists), and a later change goes up at the next Sync."
- Include the extension I found by source and probe P7's setup: after an abandoned pack hands a group back, a key the run already saw change is re-sent with its planned claim; if another member of its group is read first and seals, that key is bound to its hash-time value. Same safety argument (INV-REF (a) holds; L stays true; converges). Not observed in P7 itself, because there the changed key is read first.
- Follow-up: known-limitation (one line in the PR body).

### E-2. EDITORIAL: no test hands inlays back through the asset put (mutant M15 survives)

- Mutant M15 (`release` drops memory-kind items instead of `memoryRetry.push`) survives the whole sync suite plus my probes.
- Path: during `drain`, an `assets()` call whose open asset-class pack also holds inlays is abandoned; the inlays come back as held answers.
- Consequence under the mutant: the inlay's outcome was deleted by `takeSealed`, so `outcomeOf` throws `internal`: a loud stop with no root. Not silent, so not blocking.
- Suggestion: one test scripting a held RETURNED for an inlay oid inside a `putAssets` answer during `drain`.

### E-3. EDITORIAL: test comment on the "not read changes" case

- The test name and comment describe it as the accepted limitation. On the reconstructed round-3 code it now fails too (run `pre-run.txt`). That is expected, because its second half asserts the next run's convergence and the fake changed. The fix5 report says the "control variant passes on both bases". That is true for the round-3 probe, not for this rewritten test.
- Wording only: call it a guard of the limitation and drop any pre/post claim.

### E-4. EDITORIAL: carried, not addressed by fix5 (unchanged)

- Round 3: E-1 (owner encoding not pinned in either byte order), E-2 (the held-non-RETURNED throw is not what its test catches), E-3 (missing space in the `encode_hashes` doc comment).
- Round 2: E-1, E-3 to E-7. These include the zero-byte untracked `session.rs` and `view.rs` at the worktree root (still present; do not stage them) and the LF-only `syncRecovery.test.ts` (git still warns "LF will be replaced by CRLF").

## Task 1: the per-ref identity class, by execution

Probe file: `%TEMP%\sync3-g2e\probe\zzG2eRef.test.ts`, run in the scratch copy. Every probe applies the oracle above.

| Probe | Scenario | Current code | Round-3 code |
|---|---|---|---|
| P1 | 3 equal literal keys; the read key and an unread key change at seal | pass: k1 new, k2/k3 hash-time; run 2 pushes k3; run 3 `unchanged` | FAIL |
| P2 | 3 equal literal keys; the read key is unreadable at seal | pass: k1 omitted `unreadable`, k2/k3 sealed from k2 | FAIL |
| P3 | hash-named H and literal L with equal bytes; H corrupt at seal | pass: H omitted `unreadable`, L sealed from L's bytes | FAIL |
| P4 a/b | claim collision: literal A becomes B's bytes at seal, both listing orders | pass: both name B's bytes | pass |
| P5 | 7 empty sides; vectors arrives after `pushBegin` and changes on every read | pass: vectors omitted `changed`, 6 sides empty | FAIL |
| P6 | side pack abandoned after the empty-side group sealed, iris changes before the re-send | pass | pass |
| P7 | duplicate group, read key re-sealed new, then the inlay put abandons the asset pack | pass: k1 new, k2 hash-time | FAIL |
| P8 | two back-to-back owned RETURNED answers for a duplicate group whose read key changed | pass | FAIL |
| P9 | repair: missing oid shared by two keys, the first changes before the repair seal | pass: `repaired 1, gone 0`, object restored with the original bytes | pass |
| P9b | repair: both sharing keys change | pass: `repaired 0, gone 1` | FAIL |
| P10 | a side becomes empty at seal while the empty oid is already in the folder | pass | pass |
| P11 | the empty-side frame answered RETURNED twice (memory path) | pass | pass |

The fix5 repository tests that fail on round-3 code (red run, `pre-run.txt`, with the current fake):
- dup-a;
- the "not read" case;
- 7 empty sides;
- non-last empty side;
- D5 converging sides;
- D6 inlay size;
- size after a second change;
- tree-stage handback;
- 40-member group;
- the D7 repair count (`syncRecovery`).

The remaining items from the brief:
- **Shared-oid inlays.** Unreachable: the inlay id is inside the hashed plaintext. The guard passes.
- **Missing outcome.** `outcomeOf` throws `internal`. I traced every path that removes or omits an outcome:
  - `memory`: rot, unreadable, bind, moved, too-large, requeue;
  - `settle`: answered, RETURNED or requeued;
  - `assets`/`settleAsset`: every owner answered or `internal`, rest requeued;
  - `takeSealed`: always followed by a requeue that ends in a new outcome before `outcomeOf` runs.
  - A handback during the tree stage happens after `outcomeOf`; the pre-publish net catches it (M10 is killed by the tree-stage test).
  - So the fallback mutant M1 is equivalent today.
- **Claim collision.** In the memory path, a re-hashed claim equal to a sealed oid binds (`sealed.has`). One equal to an open group joins it. In the asset path, Rust's `Duplicate` answers OK under the claim. P4 and the D5 test pass.

### Sites hunted for a fifth member

**Changed sites, now per ref (source read, `syncPush.ts`):**
- D1 `refs`/`held` (155-158, 533-562);
- D2 `outcomes` keyed by `refOf` (607-621, 634);
- D3 per-ref `outcomeOf` (1027-1036);
- D4 throw;
- D5 bind or join (706-719);
- D6 the size travels with the outcome (`bind` and `settle` use the read length; `sealedSize` accepts a size only at the sealed oid);
- D7 `repaired = missing.filter(holds)`;
- D8 `uniqueRefs`;
- D9 bytes from `lens`.

**Safe sites re-checked:**
- **S1.** One frame per claim per `putObjects` call (the `open` map). Mutant M11 (one frame per ref) survives because Rust/fake `Duplicate` answers OK, so S1 is not load-bearing.
- **S2.** `pack.rs` `begin_object` returns `Duplicate` when the oid is already in the open pack's `oids`, and `push.rs` `settle` turns `AddErr::Duplicate` into `PUT_OK`. `seal_asset` opens the file but reads no bytes before `open_object`. The fake now matches (`packHolds`).
- **S3.** Tree sources stay by oid; a leaf mismatch rebuilds.
- **S4.** `need` by oid.
- **S5.** `hash_assets` positional, one answer per request (`push.rs`); `sealedSize` handles a short answer as `changed`.
- **S6.** Pure functions.
- **S7.** Carry by key and side id (`Parent.item`, `Parent.side`).
- **S8.** Handback releases every ref under the oid.
- **S9.** Closure from final entries.

**Also outside the advisor's list:**
- `syncView.ts` `Walker` dedupes TreeRefs by oid and parses a bucket with the first ref's set and index. Safe: an asset bucket and an inlay bucket cannot share bytes (their entry oids differ by kind byte), and the closure is content-only.
- `Cmd::Hash` (`sealedSize`) is allowed in the `Packs` and `Repair` phases (`push.rs` `next_phase`), so the extra hash call is valid natively.

## Task 2: the accepted limitation and the surviving mutants

**Limitation: SAFE (EDITORIAL, record it per E-1).**
- The unread member's oid is its own hash-time read: INV-REF (a).
- The object exists. The group's read member sealed it under that very oid, and equal oid means equal bytes: INV-REF (b).
- The pre-publish net checks it.
- `root.state` is computed from the final entries, so it covers what the root carries (DESIGN 0.3, "A root's state covers exactly what the root carries"; my oracle asserts it).
- `pending.baseState` holds the member at its hash-time oid. The live value differs, so L is true and the next Sync pushes it with no dialog. Executed in P1 (run 2 publishes k3's new bytes, run 3 is `unchanged`) and in the repository "not read" test.
- No data is lost: the newer bytes stay local.
- A puller in between receives a value the key really held during the push. This is the same exposure DESIGN already accepts for every ref whose planned oid is not needed: dedupe 4.6, never re-read at seal.
- It does not apply to sides or inlays, which the page hashes at seal (P5, the 7-side test).

**Surviving mutants (named by fix5; re-run by me, `mut-out.txt`):**
- **M1 (missing outcome read as ok): survives, equivalent.** No reachable path leaves a needed ref without an outcome when `outcomeOf` runs (see Task 1). The throw is a defensive net.
- **M2 (no bind-without-send for an already sealed claim): survives, equivalent.** The frame is offered again. If the open pack holds the oid, Rust answers `Duplicate` → OK. If that pack has finished, Rust writes a second copy. Either way the ref is bound to its own verified claim.

**My own mutants:**
- **Killed:**
  - M3 (rest of a group marked changed);
  - M6 (page hash removed);
  - M7 (memory OK binds only the first of a group);
  - M8 (repaired counted on status);
  - M9 (asset OK-at-claim binds only the read ref);
  - M10 (net removed);
  - M16 (asset groups keyed by ref);
  - M17 (not-needed rule removed);
  - M18 (group bound at the read member's new oid).
  - Each is killed by at least one repository test, not only by my probes.
- **Survive:**
  - M5 (outcomes kept on handback): equivalent; every released ref is re-sealed and its outcome overwritten before use.
  - M11: equivalent, see S1.
  - M13 (plan size kept on a matching re-read): equivalent; equal hash means equal length.
  - M15: E-2.

## Task 4: whole S3b diff, critical contracts

- **Durability/commit order.** The publish path in `syncPush.ts` runs in this order:
  1. `pushBegin`;
  2. the seals in class order (leaf, side, asset, inlay, drain), then the tree;
  3. the pre-publish net;
  4. `pushPrepare(table, baseState)`;
  5. `pushPublishRoot`.

  The net and every `internal` stop come before `pushPrepare`. Rust production code is unchanged since round 3, where this order and verify/advance were confirmed. A decline at the low-space question writes nothing (it happens before `pushBegin`).
- **Crash recovery and adoption.** `recoverPending` is unchanged. A root in `verifyFailed` is never re-verified (S3-CRASH, S3-VFNOADOPT tests green).
- **Verify.** A published root's closure is built from the final entries plus every first-phase leaf and parent, the buckets and the omitted list. The verify runs before the advance.
- **Session and key hygiene.** No change in fix5. The `newer` path still calls `discardOnClose` (F2 closed).
- **Binding.** The per-ref identity class is closed, as above.
- **Base record.** `baseState` = carried + permanent (0.4); `rootState` = carried only (B3 test green).
- **Earlier findings re-checked:**
  - F1 (Rust verify memory): push.rs unchanged.
  - F2: closed.
  - A and G2C-1: the owner rule is unchanged and the G2C-1 test passes.
  - B1 to B4: their tests are present and green (`syncPush.test.ts` rts:2 and the busy mark; the `syncRecovery.test.ts` recovery closure; `syncPushRows.test.ts` "root state covers only what the root carries").
  - G2D-1: closed (Task 1).
- **Async interleaving.** Every native call is awaited in sequence. The new code has no `Promise.all` and no shared mutable state across concurrent tasks.

## Rebuttals from the previous round

- The fix5 report contains no formal rebuttal to round 3.
- Round-3 E-1 to E-3 are "outside this brief": they stay open as editorial (E-4), not contested.
- The advisor's accepted limitation: ACCEPTED (Task 2).

## Maintainer questions

None. The limitation is a consistency-preserving freshness trade-off already accepted by the design for not-needed refs, not a new product choice.

## Non-blocking improvements

- **For S4 (pull).** A hash-named key whose file is corrupt, and whose name-derived oid is already in the folder, is not read (DESIGN 0.3/4.6). Its bucket entry then carries the listing size of the corrupt file, not the length of the object it names.
  - Executed in P3, second run: size 17 against an object length of 26.
  - The run publishes once more, and the following run is quiet.
  - No loss: the named object holds the correct bytes for the name.
  - The S4 pull should check the oid, not the size, for bucket entries (DESIGN 5.2 names the oid check only), or tolerate the mismatch for hash-named keys.
  - This is outside the per-ref class.
- **E-2 test.**

## Evidence

All runs were executed by me on 2026-12-22, Windows 11. Node runs used `node node_modules/vitest/vitest.mjs` with `NODE_OPTIONS=--max-old-space-size=8192`.

1. **`cargo test --lib --locked sync_folder`** (worktree `src-tauri`): `290 passed; 0 failed; 1499 filtered out`, exit 0. Log: `cargo-test.txt`.
2. **vitest `src/ts/drive/sync src/ts/storage/store2/rtb`** (worktree): 18 files, 293 passed, exit 0. Log: `vitest.txt`. Adaptation (the brief's second path holds no tests): `src/ts/storage/tests/store2/rtb`, 7 files, 177 passed, exit 0. Log: `vitest-rtb.txt`.
3. **`pnpm check`** (worktree): `COMPLETED 12281 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0. The warnings are the pre-existing tsconfig "would overwrite input file" ones. Log: `pnpm-check.txt`.
4. **Scratch copy `wt\`.** A robocopy of the worktree without node_modules, .git, .claude, Agents, docs, theme-packs or `src-tauri\target`/`gen`; `node_modules` is a junction to `C:\Projects\RisuAI\node_modules`. All files under `src/ts/drive/sync` and `src-tauri/src/sync_folder` were hash-checked equal to the worktree before use (0 mismatches).
5. **Probes.** `probe\zzG2eRef.test.ts` copied to `wt\src\ts\drive\sync\tests\`: 13 passed (`probe2.txt`). `probe1.txt` and `probe-p3.txt` are the debug runs behind the P3 size observation.
6. **Round-3 reconstruction.** `sync3-g2c\wt` `syncPush.ts` plus `sync3-g2d\fix4-syncPush.diff` (`git apply --ignore-whitespace` in `pre\`) gives SHA-256 118A9191C3FE9EED..., equal to the advisor's round-3 hash. It was swapped into the scratch copy, run (`pre-run.txt`: 17 failed, 63 passed across `syncPushRows`, `syncRecovery` and the probes), then restored (hash 188F96C4693340F8 re-checked).
7. **Mutants.** `mut.ps1` applies each to exactly one match in the scratch `syncPush.ts`, runs `src/ts/drive/sync` (19 files including the probe file), then restores the bytes and asserts the hash. Final hash 188F96C4693340F8, equal to the baseline. Log: `mut-out.txt`. The background task reported exit 1 only from the script's tail (the restore hash was verified).
8. **By source, not executed.** Rust `Duplicate` semantics (`pack.rs` `begin_object`, `push.rs` `settle`/`seal_asset`/`put_asset`); `next_phase` allowing `Hash` in `Packs`/`Repair`; the Rust mutant claim of fix5 (I did not re-run the Rust mutant).
9. **Repository.** No repository file was written. Git use was read-only (`status`, `diff`, `log`). `git apply` ran only inside `%TEMP%\sync3-g2e\pre` (no repository index touched). `cargo test` and `pnpm check` wrote only their usual build output in the worktree.

## Artifacts (all under C:\Users\yor42\AppData\Local\Temp\sync3-g2e\)

- `result.md` (this file)
- `cargo-test.txt`, `vitest.txt`, `vitest-rtb.txt`, `pnpm-check.txt`
- `probe\zzG2eRef.test.ts`, `probe1.txt`, `probe2.txt`, `probe-p3.txt`, `probe-p37.txt`
- `pre\syncPush.r2.ts`, `pre\fix4.patch`, `pre\syncPush.ts` (round-3 reconstruction), `pre-run.txt`
- `mut.ps1`, `mut-out.txt`
- `wt\`: scratch copy. Its `node_modules` is a junction to the main checkout: remove only the link, never recurse through it. It also holds the probe file `wt\src\ts\drive\sync\tests\zzG2eRef.test.ts`.
