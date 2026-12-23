[EDITORIAL]

# Gate 2 r1: S4af batch (#2778, #2779, #2780, #2781), commits A and B, uncommitted working tree

Reviewer: opus-reviewer, fresh, 2026-12-23. Dispatch `sync4af-g2r1`.
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sync4af`, branch `claude/sync4af`, HEAD ffd98961e (plan commit on d0b2c0119). The implementation is uncommitted: 15 modified tracked files (`git diff --stat`: +651/-55) and 4 untracked records under `Agents/stages/410/`. The review covers the working-tree diff against HEAD. Host: Windows 11 26300, NTFS C:, rustc 1.98.1 stable-msvc, node 24.19, vitest 4.1.12.
Spec: `PLAN-S4af.md` r2 (Gate 1 accepted), rulings MC-15630..15632 (`Agents/mc/sync4af.md`, all `Kind: product ruling`), MC-15340..15348.

## Summary

- No SUBSTANTIVE finding. Two EDITORIAL findings, both about doc text: a stale wire-contract doc on `ProbeAnswer`, and a `foldKey` doc that states a sampled equality as fact, in history wording.
- All four critical contracts hold in source, and every plan mutant I re-ran (25 Rust, 9 TS) has a killing row:
  - the A4 GC in `cleanup_other_stages` and `run_recover`;
  - the A2 create-then-flush order;
  - the pull's pre-write stop (the probe walk, the device check and the memo);
  - the MC-15632 fold.
- Two of my own extra mutants survive, both behaviour-equivalent or harmless. They are listed under non-blocking improvements.
- `cargo test --lib --locked sync_folder` in the worktree gives 379 passed, 1 failed, 1 ignored.
  - The one failure (`s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`, key `assets/a:b.png`) is pre-existing on this Windows host. It fails the same way on a scratch extract of the base d0b2c0119.
  - It passes on Linux: rust-check CI on 8a38cadfb, an ancestor with byte-identical `tests_vectors.rs` and `asset_batch.rs`, is `success`.
- `vitest run src/ts/drive/sync` in the worktree: 23 files, 631 tests passed.
- `keyRules.ts` and its Rust mirrors are untouched. Every touched file keeps its line endings. The exception is `syncVectors.json`, which the producer writes as LF; its index blob is LF either way.

## Findings

### E1. EDITORIAL: the `ProbeAnswer` doc no longer describes the probe's answers
- Where: `src/ts/drive/sync/syncNative.ts:246-250`. This file is not in the diff.
- What it says: `file` is "any entry that is not a folder", and `cannot-hold` means the host "cannot name the key's path (over its name or path limit)".
- What the probe does now (`pull.rs:520-534`, `ancestor_step` at `pull.rs:470-490`):
  - a link at the key is `cannot-hold`, not `file`;
  - `cannot-hold` also covers a key under a file, a key under a dangling link or a link to a file, and (on Windows) a device path.
- The Rust doc of `probe_asset_keys` (`pull.rs:536-545`) was updated. This TS doc on the same wire contract was not.
- Correction: reword the two clauses to match the N11 doc in `pull.rs`. This is doc only; no behaviour changes.
- Follow-up class: known-limitation if it is not fixed here; it is a one-line fix in this PR.

### E2. EDITORIAL: the `foldKey` doc states an unproven equality as fact, in history wording
- Where: `src/ts/drive/sync/pullClasses.ts:64-70`.
- Text: "It equals the NFC of the earlier fold followed by the sigma step, which is why every earlier stop is kept."
- Confidence: MC-15632 and plan I3 call the superset "sampled, not proven" (2.28M and 4.76M keys). My own reasoning supports the equality: lowercase commutes with canonical decomposition up to the reordering that the trailing NFC fixes, and the only mark with a case mapping (U+0345) maps only under uppercase. I did not prove it and did not execute it beyond the R2b guard pairs. The comment should carry the record's confidence or its reason.
- Wording: "the earlier fold" and "every earlier stop" are history wording. Comments state invariants, so name the rule instead, for example "every pair that NFC-then-lower-case joins (MC-15345) is still joined".
- Follow-up class: known-limitation (wording).

## Contract-by-contract check (source and execution)

### (1) A4 GC: `cleanup_other_stages` (`stage.rs:327-347`), called in `run_recover` (`push.rs:1608-1609`)
- Placement: the call runs after `stop_newer` and the phase check (`push.rs:1594-1601`), so a `newer` stop deletes nothing.
  - D4 pins this. Mutant M23 (cleanup moved before `stop_newer`) is killed by D3 and D4.
- Entry filter: `DirEntry::file_type().is_dir()`, which does not follow a link.
  - On Windows, std's `FileType::is_dir` is `!is_symlink && is_directory`. A name-surrogate reparse point (a symlink or a junction) is `is_symlink`. Source: rust 1.98.1 `library/std/src/sys/fs/windows.rs:1197-1214`.
  - So a link or junction named like a folder id is skipped. M24 (`fs::metadata`) is killed by the D3 link arm, which ran on this host: no diagnostic line in a `--nocapture` run.
- Names that are not an `Id26` are dropped by `filter_map(Id26::parse)`, and the bound id is skipped.
- Each folder is decided by its own record: `BaseStore::read` is a pure read (`base.rs:684-690`).
  - `cleanup_stages` deletes nothing unless the record is Missing or Ok (`stage.rs:301-306`), and it keeps the snapshot that `pull_snap` names (`base.rs:456-459`).
  - Mutant "M18/M19" (each other folder cleaned as Missing) is killed by D3: h/p, and i and j.
- `remove_dir` (non-recursive) runs only when the record is Missing or Ok (`stage.rs:341-344`). M20 (always) and M22 (`remove_dir_all`) are both killed by D3 (`k_dir` and `h`).
- Inside a folder directory, `cleanup_stages` checks children with `file_type` (no follow) and removes them with `remove_dir_all`, which does not traverse links. This is the pre-existing N9 code.
- Another live pull: binding is single-folder (`record.rs:366-387`: another id is `FolderChanged`), the desktop is single-instance (`lib.rs:981`), and sessions occupy one slot. A forgotten folder's kept record still names its pending snapshot, so that stage stays.
- `stagesRemoved` has no consumer beyond tests and the vectors (Grep). The larger count changes nothing on the TS side.

### (2) A2 durability order: `ensure_stage_dir` (`stage.rs:353-359`), called at `pull.rs:326`
- `create_dir_all(snap)` comes first. A creation error is `Io`.
- Then `sync_dir` runs on the folder directory, `sync-stage` and `local`, in that order. Errors are ignored, as in `publish` (`stage.rs:250`).
  - Each flush makes the entry of the directory below it durable. The snap directory's own entries are flushed by `publish`.
- The call sits after the keys check (`pull.rs:318-321`) and the order check (`run_view.split`, `pull.rs:322-324`), and before `stage_all`.
- Killed by D1: M15 (order reversed), M15a (folder flush removed), M15c (local flush removed), flush-before-create, and the call removed. M16 (a flush error propagated) is killed by D2.
- An extra mutant of mine, the call moved before the key and order checks, survives. See non-blocking improvement 1. The code itself is correct.
- A new `Io` can arise only where `create_dir_all` of the stage path fails: `sync-stage` is a file, or the disk refuses. Before this change, any object staged in that state failed with `Io` too.

### (3) The pre-write stop: the probe walk (`pull.rs:424-551`)
- Leaf:
  - a device form gives CANNOT (Windows only);
  - `symlink_metadata` gives dir FOLDER, link CANNOT, other FILE;
  - an error goes through `leaf_answer_of`: `InvalidFilename` CANNOT, `NotFound` or `NotADirectory` walk, anything else `Io`. That is today's `Io` rule for every other kind.
- Walk:
  - it runs nearest first over the ancestors strictly below `base`, so `<base>/assets` is included;
  - at a link it follows with `fs::metadata`: dir ABSENT, other CANNOT, `NotFound`/`NotADirectory` CANNOT, else `Io`.
- Cases that pull today and still pull:
  - A valid library: when the leaf exists, no walk runs.
  - A missing `assets` folder: `NotFound`, then the walk reaches `base` and answers ABSENT. Pinned by the K1 fresh-base arm.
  - A link to a folder as an ancestor: ABSENT (K4 arm).
  - A file at a listed local key and a target key under it: this was already a `folder` stop. It now also carries `store` (K8, plan Risks). The stop is unchanged.
  - A live link at a key: the listing (`asset_batch.rs:983-986`) lists a resolving link, so it is never probed.
- New `Io` sources:
  - An ancestor's `symlink_metadata`, or `metadata` on a link, failing with a kind other than not-found. When the leaf already resolved to `NotFound`, every ancestor up to the missing component was traversable, so I found no reachable state (reasoning).
  - `std::path::absolute` failing. It fails only on an interior NUL (std `sys/path/windows.rs:185-209`), which the key rules refuse.
- Memo (`pull.rs:497-517`): verdicts are stored per ancestor path and are intrinsic to that path. A missing ancestor takes the verdict of the first existing one above it. The probe writes nothing, so a verdict cannot go stale within a request.
  - Mutant "memo always ABSENT" is killed by K1 and K2.
  - A mutant that disables memo hits survives, because the output is the same. See non-blocking improvement 2.
- Windows device check:
  - K6 passes here.
  - M7 (removed) and M8 (leaf only) are killed by K6. M8 reaches only `nul/x.png`.
  - The `\\?\` and MAX_PATH corner and Win10 stay the plan's named limitations.
- Linux: the `ENOTDIR` path of K1's deep arm and M6 run only on Linux (rust-check CI). I could not execute them here (no Linux run), so this is reasoning. On Linux the leaf `ENOTDIR` maps to `NotADirectory`, which continues the walk; an `Io` mutant on that arm would fail K1's `unwrap`. M6 as a classifier change is also killed by K5 on every host.

### (4) The fold (`pullClasses.ts:71-73`)
- The fold only compares keys; it never names a path. The two call sites are `pullClasses.ts:169` and `:196`. The other fold, in `assetBatchPipeline.ts:106`, is separate and unchanged.
- No key becomes unreadable (MC-350). More pulls stop: ς/σ pairs, and case pairs before a combining mark. MC-15632 and MC-15343 rule these over-stops.
- There is no Rust or vector fold mirror: a Grep of `sync_folder` for `to_lowercase`, `unicode_normalization`, `.nfc(` and `.nfd(` finds 0 matches.
- Executed on the literal base fold `normalize('NFC').toLowerCase()`:
  - R2, both R2c rows and R2d fail;
  - all five R2b rows and R3 pass (the guards).
- Mutants: M11 is killed by R2 and R2d, M12 by R2c (both), M13 by the first arm of R2d. MN2 (leading NFD removed) survives, as the plan argues.

### (5) The vectors and the TS lockstep
- `syncVectors.json` differs in exactly 4 lines: two names, `answer` 0 to 3, and `reply` `0202010000` to `0202010003`.
- The producer rows (`s4a_vec_rust_producer_regenerates…`, `s2_vec_…`) pass in the worktree, so the committed JSON equals the producer's output.
- `FolderModel.underAFile` agrees with Rust on every case the model represents. M10 (the rule removed) is killed in four places:
  - the vectors consumer N12;
  - the `pullProbeKeys` fake row (K7b);
  - the KEYSET row "a target key under a local file";
  - `S4af-UNDERFILE` (K8).

## Rebuttals from the previous round

None. This is Gate 2 r1.

## Accepted limitations carried (checked, not reopened)

These are the plan's Risks and Out of scope (PLAN-S4af r2):
- Win10 device mapping (UNCERTAIN);
- the over-stop on a `nul` segment beyond MAX_PATH;
- other volumes and macOS for the fold;
- inlay keys (residue 5);
- a live link at a key replaced as before;
- `sync-stage` itself being a link is followed by `read_dir` (pre-existing, MC-011).

Their invariants hold in the diff, and no reopen trigger fired.

## Maintainer questions

None.

## Non-blocking improvements (advisory; they do not affect the token)

1. Pin where `ensure_stage_dir` is called.
   - Mutant: move `ensure_stage_dir` above the keys and order checks in `run_stage_objects`. It survives all 381 `sync_folder` rows.
   - Consequence if this regresses: a stage request refused with `order` or `session-gone` would create `sync-stage/<folder>/<snap>` and flush three directories. That is an empty directory, which N9 removes at the next run. No data is lost.
   - Suggested row: `run_stage_objects` before `run_view` answers `Order` and leaves no `sync-stage` directory. It costs about 8 lines.
2. The memo is not pinned.
   - Turning memo hits off survives, because the output is the same. The plan's cost claim ("one call per distinct parent per request") is unexercised.
   - The probe calls `fs::` directly, so pinning it would need a seam. This is optional.
3. Records and PR body wording:
   - Plan I2 and S4 say that today `nul` is "a whole-request `io`". The implementer's red log (`S4af-impl-a.md`, deviation 1) reports that the base answered ABSENT for `assets/nul` on this host, so the base would have let the pull write to `nul`. I did not re-execute this on the literal base. The handoff and PR text should state the observed behaviour.
   - S2's "a key under a link to a real folder proceeds" is true at the probe level only. The asset listing lists a resolving link as a key (`asset_batch.rs:983-986`), so the pull's `folder` rule stops such a key, as it did before (pre-existing, unchanged).

## Evidence

| # | Command / source | Result | What it tests |
|---|---|---|---|
| 1 | `cargo test --lib --locked sync_folder` in `<wt>\src-tauri` (log `g2scratch\cargo-wt.log`) | 379 passed, 1 failed, 1 ignored. Failure: `s4a_vec_the_consumer_…` at `tests_vectors.rs:1054`, "assets/a:b.png" | the worktree diff on Windows |
| 2 | same command on a `git archive d0b2c0119 src-tauri src` extract, separate target dir (`g2scratch\cargo-base.log`) | 367 passed, 1 failed (the same test, the same message), 1 ignored | the failure is pre-existing on this host. Mechanism: on Windows, `PathBuf::push("a:b.png")` treats `a:` as a drive prefix and replaces the path, so `guarded_asset_path` refuses the key |
| 3 | `gh run list --repo yor42/RisuTanium --workflow rust-check.yml` | 8a38cadfb (main, ancestor of HEAD; `git diff --stat 8a38cadfb d0b2c0119` on `tests_vectors.rs` and `asset_batch.rs` is empty) `success`; `cargo test --lib --locked` on ubuntu (`rust-check.yml:84`) | the consumer test passes on Linux (CI execution, not mine) |
| 4 | `node node_modules\vitest\vitest.mjs run src/ts/drive/sync` in the worktree | 23 files, 631 passed | the TS side |
| 5 | Rust mutants (`g2scratch\rsmut.ps1`, results `g2scratch\rsmut-results.txt`), scratch extract of the base overlaid with the worktree's 7 `.rs` files and `syncVectors.json` (SHA-256 identical), full `sync_folder` suite per mutant | all killed except two (see the table below) | the plan's mutants and my extras |
| 6 | `cargo test --lib --locked s4af -- --nocapture` on the restored scratch tree | 12 passed, no `diagnostic:` line | the K2, K3 and K4 links and the D3 link arm really ran on Windows (Developer Mode; `New-Item SymbolicLink` succeeds) |
| 7 | TS mutants (`g2scratch\tsmut.ps1`, results `g2scratch\tsmut-results.txt`) on a scratch copy of `src` and the configs, `patches/` copied, `node_modules` junction to the worktree's | see the table below | the fold, FolderModel, MA110, MA82-c and MA21-g |
| 8 | `git ls-files --eol`, plus a byte count of CRLF and bare LF per changed file | 14 files CRLF with 0 bare LF; `syncVectors.json` w/lf, i/lf | line endings |
| 9 | `git diff --name-only` | no `keyRules.ts`, `asset_batch.rs`, `durable_write.rs`, `chunked_io.rs`, `assetKeyParity.*` or capabilities | I1 (MC-15631) |
| 10 | Grep of the added comment lines for history words and line numbers | only the E2 wording | the comment rule |

Rust mutant table (failing rows; the pre-existing vectors-consumer failure is omitted):

| Mutant | Killed by |
|---|---|
| M1 walk removed (base-equivalent for K1, K2 and K6) | K1, edited `s4a_probe_answers…`, K2/K4 row, K6, `s4a_vec_rust_producer…`, `s2_vec_rust_producer…` |
| M5 walk ABSENT at the first missing ancestor | K1, K2/K4 row |
| M6b walk stops before `<base>/assets` | K1 |
| M2 link to a folder answers CANNOT | K2/K4 row |
| M3 dangling ancestor link as a dir | K2/K4 row |
| M4 leaf link FILE (base-equivalent for K3) | K3 |
| M7 device check removed | K6 |
| M8 device check on the leaf only | K6 |
| memo always ABSENT | K1, K2/K4 row |
| memo hits disabled (`memo.get(path)`) | SURVIVES (output-equivalent; improvement 2) |
| `ensure_stage_dir` call removed (base-equivalent for D1) | D1 |
| `ensure_stage_dir` before the key and order checks | SURVIVES (improvement 1) |
| M15 order reversed, M15a, M15c, flush before create | D1 |
| M16 flush error propagated | D2 |
| M17 other-folder cleanup removed (base-equivalent for D3 and D4) | D3, D4 |
| M18/M19 other folder cleaned as Missing | D3 |
| M20 `remove_dir` regardless of the record | D3 |
| M22 `remove_dir_all` | D3 |
| M23 before `stop_newer` | D3, D4 |
| M24 type through `fs::metadata` | D3 (link arm) |

TS mutant table:

| Mutant | Result |
|---|---|
| base fold `normalize('NFC').toLowerCase()` | 4 failed: R2, R2c ×2, R2d. R2b ×5 and R3 pass (guards, as labelled) |
| M11 | R2, R2d |
| M12 | R2c ×2 |
| M13 | R2d |
| MN2 (leading NFD removed) | survives over `pullClasses.test` and `syncPullRows.test` (193 passed), as argued in the plan |
| M10 FolderModel rule removed | 4 failed: K7b fake row, N12 vectors consumer, KEYSET "a target key under a local file", `S4af-UNDERFILE` |
| MA110 | X7 |
| MA82-c (`key.length`) | T5 |
| MA21-g | T3 |

Reproducers red on the base:
- R2 and R2c: executed on the literal base fold.
- K1, K2, K3, K6, D1, D3 and D4: shown through the base-equivalent mutants above (M1, M4, the call removed, M17). The tests themselves do not compile on the base, because `tests_pull.rs` imports the new seams.
- The implementer's literal red log (`S4af-impl-a.md`) agrees, but I did not re-execute it.
- The guards (T1, D2, R2b, R3, T3, T4, T5, X7) pass before and after, as labelled. MA19-j, MA21-i, M9, M9b and M14 are from the implementers' reports and were not re-run by me.

Not executed by me:
- Linux runs (K1's `ENOTDIR` arm, M6);
- Win10;
- `pnpm check` and the full suite (per the brief).

## Hand-back checklist vs diff (MC-329)
- `S4af-impl-a.md` and `-b.md` file lists match `git diff --name-only`.
- Small differences from the plan's Expected files: K8 sits in commit A's `syncPullRows` edit rather than commit B's, and `syncPullRows` is shared between A and B.
- The implementers declare these deviations: K6 was ABSENT on the base, D4 is red on the base, K8's second arm is an existing row, and there is the extra `link_answer_of` seam. They match the diff.
- The impl-a line "syncVectors.json … unchanged convention" is loose: the base checkout was CRLF in the working copy and is now LF. The index blob is LF either way, so nothing changes in the repository.

## Artifacts (scratch, outside every repository; all mine)
Under `C:\Users\yor42\AppData\Local\Temp\sync4af\g2scratch\`:
- `base.tar` and `base\`: the d0b2c0119 extract of `src-tauri` and `src`, overlaid with the worktree's changed files and restored after each mutant;
- `target\`: the cargo target dir;
- `tsmut\`: a copy of `src`, the configs and `patches`. Its `node_modules` junction has already been removed non-recursively;
- `rsmut.ps1`, `tsmut.ps1`, `rsmut-results.txt`, `tsmut-results.txt`, `cargo-wt.log`, `cargo-base.log`;
- `d_*.diff`;
- `linkprobe\`.

The worktree's `src-tauri\target` was used by run #1 (gitignored). `git status` is unchanged.
