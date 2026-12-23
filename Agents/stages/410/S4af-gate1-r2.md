[EDITORIAL]

# Gate 1 r2: PLAN-S4af r2 (#2778, #2779, #2780, #2781), opus-reviewer, 2026-12-23

## Summary

Reviewed `C:\Projects\RisuAI\.claude\worktrees\sync4af\Agents\stages\410\PLAN-S4af.md` (designer r2) against the source at d0b2c0119. The worktree is clean apart from the untracked plan and `Agents/mc/sync4af.md`. Rulings checked: MC-15630..15632 and MC-15340..15348.

Round 1's two SUBSTANTIVE findings are closed:
- **S1 (Linux walk).** Step 3 now continues upward on `NotFound` and `NotADirectory`. I re-derived every Windows error kind the walk depends on by execution; Linux was checked by reasoning only.
- **S2 (fold).** It is closed by the amended MC-15632 fold. Over 47,774,764 sampled inputs, F equals NFC(W(k)) followed by σ. That makes F a superset of W on the sample by construction. It also means every pair F newly joins is a pair whose W images are canonically equivalent, which is the ruled case-or-normalization class.

No new SUBSTANTIVE defect found. Five EDITORIAL findings:
- E1: commit A is still red for TS at syncPullRows.test.ts:903 (r1 E5 is only partly closed);
- E2: D1 cannot tell a flush that runs before the directories exist from a real one;
- E3: gaps in the expected files and test plumbing;
- E4: the walk's error mapping has no seam that kills a mutant;
- E5: small spec gaps.

There is one Maintainer question: MC-15630's text says a link at the key stops, but the plan stops only for an unlisted link.

Blocking caveat: none for the token. The Maintainer question should be asked before the MC-15630 record is reworded. It does not block the rest of the plan.

## Findings

### E1. EDITORIAL: commit A is not green for TS. The FolderModel change flips syncPullRows.test.ts:903, which the plan gives to Coder B in commit B.

- Commit A owns `syncNativeFake.ts` `FolderModel.probe` (PLAN:86, :112). With the change, a key under a file key answers `cannot-hold`.
- `syncPullRows.test.ts:903`, the row 'a target key under a local file', holds `local: ['assets/a']` through `hold()`, which calls `folders.write` (syncPullRows.test.ts:148-151, :171-173). Its target key is `assets/a/b.png`, which is unlisted, so it is probed (pullClasses.ts:87-89).
- Under the commit-A FolderModel, that probe answers `cannot-hold`, and keySetViolations adds `store` (pullClasses.ts:221-223). The row's expected `'target:assets/a/b.png:folder'` becomes `store+folder`, and the row fails.
- The plan itself predicts this change (K8: "existing rows that assert ['folder'] for this shape change"). But it gives syncPullRows.test.ts to Coder B (PLAN:113), while stating that commit A is green with `vitest run src/ts/drive/sync` (PLAN:93).
- This is reasoning from source; vitest was not run (Gate 1).
- Closure: move the :903 expectation update (and K8, which asserts the same shape) into commit A's Expected files and ownership. The alternative is to state that commit A's TS green check runs only with commit B. r1 E5 is therefore only partly closed.

### E2. EDITORIAL: D1 passes when the parent flushes run before `create_dir_all`, so the order A2 exists for is not pinned

- On a fresh stage, a mutant that calls the three `sync_dir`s before `ops.create_dir_all(snap_dir)` still produces the same logged sequence (folder dir, `sync-stage`, local, before `create:temp`). RecOps logs each call before it delegates (tests_stage.rs:93-95), and A2 ignores flush errors (PLAN:67).
- Every flush of a directory that does not exist yet fails silently. On a pull with a single `stage_objects` request, the chain is then never flushed, which reopens the #2780 A2 defect.
- Why this is EDITORIAL and not SUBSTANTIVE: the plan text fixes the correct order (create, then flush; PLAN:66-67). The defect needs a coder to deviate from it, and the opus Gate 2 reads this short function directly.
- Closure:
  - add mutant M15d, "flushes before `create_dir_all`";
  - make D1 kill it. Either RecOps overrides `create_dir_all` and logs it, and D1 asserts that it precedes the three flushes, or RecOps records each `sync_dir` result and D1 asserts that all three return Ok on a fresh stage.

### E3. EDITORIAL: gaps in the expected files and test plumbing

- **RecOps is private.** `RecOps` is a private struct of tests_stage.rs (tests_stage.rs:38), but D1 and D2 sit in tests_pull.rs (PLAN:112). The plan should say that RecOps becomes `pub(super)`, or that D1 and D2 move to tests_stage.rs. The `pub(super)` pattern already exists, as tests_pull.rs:765 `env_of` shows.
- **The log change breaks a test.** Changing RecOps' `sync_dir` log to carry a path breaks tests_stage.rs:317 `ops.at("sync_dir")`. That line should be listed as an edit.
- **Stale wording.**
  - The FolderModel doc says "a key under a file is absent" (syncNativeFake.ts:123-124).
  - The K1-edited test's comment says "its descendants are absent" (tests_pull.rs:804).

  Both state the old rule. Their files are already owned, so these are wording edits to name.
- **M6b's killer is not in K1.** M6b ("walk stops before `<base>/assets`") is killed by "K1 arm with assets a file" (PLAN:194). K1's row (PLAN:156) does not list that arm. Executed on this host (nulprobe section 4): `symlink_metadata(<base>/assets/x.png)` with `assets` a file gives NotFound os 3. The walk then reaches `assets` and answers CANNOT, and M6b answers ABSENT, so the arm kills M6b. It must be added to K1's fixture list.

### E4. EDITORIAL: the walk's error classification has no seam, so a walk-only twin of ENAMETOOLONG-d survives

- The ancestor mapping (PLAN:58-60) is the same as the leaf mapping (PLAN:50-53):
  - `InvalidFilename` answers CANNOT;
  - `NotFound` and `NotADirectory` continue;
  - anything else is `Io`.
- K5 tests only `leaf_answer_of`. If the walk inlines its own match, a mutant that maps "other error" to CANNOT in the walk survives. That is the same survivor class #2781 closes for the leaf (ENAMETOOLONG-d).
- The `fs::metadata`-at-a-link arm ("any other error is `Io`", PLAN:56) also has no killer.
- Closure: the plan states that the walk classifies `symlink_metadata` errors through `leaf_answer_of`, so K5 covers both. For the link arm, it adds a pure `link_answer_of` with a table row, or names that mutant as argued-equivalent with a reason.

### E5. EDITORIAL: small specification gaps

- (a) The plan does not say what a `std::path::absolute` error answers in step 1 (PLAN:43). It is presumably `Io`, as for any other unexpected failure. It should be stated.
- (b) `ensure_stage_dir` should run after `run_stage_objects`' key check and order check (pull.rs:315-321). A request refused with `SessionGone` or `Order` then creates no directory.
  - As placed now, it runs "before `stage_all`" (PLAN:65), which is ambiguous.
  - If it ran first, the harm would be small: an orphan directory, which N9 reclaims.
- (c) Open items says "No new product question" (PLAN:269), but the next bullet hands a ruling-scope question to the orchestrator. See Maintainer questions.

## Maintainer questions

1. **(policy-conflict, MC-15630 scope)**
   - The ruling says the pull stops when "the key itself is a link". Q1 as put to the maintainer (r1 plan, `%TEMP%\sync4af\PLAN-S4af.md:203`) covered any link at the key.
   - r2 implements the stop only for a link the store does not list (a dangling one). A live link is listed (asset_batch.rs:983-986), is never probed (pullClasses.ts:87-89), and is replaced by the commit's rename, as today (out2.txt F, executed in r1).
   - The plan proposes that the session's MC record say "a link at the key that this PC's store does not list" (PLAN:270). A product ruling's scope should not be narrowed on the orchestrator's reading.
   - Ask with AskUserQuestion:
     - (A) Record the narrowed reading. A live link stays replaced as today, and the plan stays as written.
     - (B) Also stop for a live link at the key. This needs a link flag on the listing side, which is not designed.
   - Only the live-link behaviour depends on the answer. The rest of the plan can proceed.

## Non-blocking improvements (advisory)

- **Fold doc.** The doc of `foldKey` could state that F equals NFC of the old fold, followed by σ (equal on 47.8M inputs, below). That explains in one line why every old stop is kept. Benefit: reviewers do not need to rerun the sample. Cost: none.
- **Memoising the device check.** The step-1 device check could share the per-request ancestor memo. Benefit: fewer `GetFullPathNameW` calls on deep 65,536-key requests. Cost: a few lines.
- **K8 reasons.** This is r1's advisory: `store+folder` for a key under a listed local file. The plan keeps it and notes it in Risks. That is fine.

## Simpler path (MC-777, advisory)

- **Probe.** None further. The single-primitive walk was adopted, and its error mapping is the leaf's. Sharing one classifier (E4) is the remaining simplification.
- **Fold.** The ruled formula equals `sig(NFC(W(k)))` on every sampled input. Written that way, it would be a superset of W by construction rather than by sample. The ruling fixes the formula, and the outputs are identical on the sample, so this is advisory only.
- **A4.** None found. Running `cleanup_stages` per folder under that folder's own record is the smallest correct mechanism.

## Previous-round findings and dispositions

| r1 finding | r2 disposition | Ruling |
|---|---|---|
| S1 | NotADirectory continues; K1 deep arm with no `cfg` gate; M6 | ACCEPTED. PLAN:58. Windows kinds executed (nulprobe section 3: `f.png/y/z.png` and `f.png/y` give os 3). On Linux, ENOTDIR maps to NotADirectory (reasoning). |
| S2 | fold per amended MC-15632; R2c; R2b; NFD mutants | ACCEPTED. rows.mjs: W fails R2, R2c and R2d's second arm; F passes all. M11, M12 and M13 are each killed by their named row; MN1 and MN2 pass every row and equal F on 47.8M inputs. |
| E1 | K2 pattern on K4 and the D3 link arm; M24 | ACCEPTED. Dir links can be made on this host (nulprobe section 5). |
| E2 | `remove_dir` only over Missing or Ok; D3 j2; M20 | ACCEPTED. |
| E3 | wording | ACCEPTED for the wording. The ruling-scope question remains (Maintainer questions). |
| E4 | Expected files | ACCEPTED for the r1 items. New gaps are in E3 above. |
| E5 | TS lockstep in commit A | NOT ACCEPTED as fully closed. syncPullRows.test.ts:903 still flips in commit A (E1 above). |
| E6 | (a) walk checks `assets`, M6b; (b) errors stated | ACCEPTED, except that M6b's killing arm is missing from K1 (E3 above). |
| E7 | S6 reworded | ACCEPTED. PLAN:146. |
| Advisories | K8 kept; MAX_PATH `nul` corner a known limitation; A2 flush count kept; walk adopted | ACCEPTED. |

## Accepted limitations checked (not findings)

- **Residues 1, 4 and 5 (P8).** Their invariants are unchanged, and no reopen trigger has fired.
- **Win10 device mapping and macOS/APFS fold.** Both are UNCERTAIN and declared out of scope. The device check reads the host's own mapping, so a Win10 host that maps `con` stops by name, as MC-15631 rules.
- **MAX_PATH `nul` corner.** It is recorded as a known limitation (PLAN:233).

## Answers to the brief's specific checks

- **Rust mirror of the fold.** None.
  - A Grep of `src-tauri/src` for `to_lowercase|unicode_normalization|nfc(|nfd(` has no match under `sync_folder`.
  - `asset_batch.rs:403-405` `route_key` is the write-routing key of the asset batch writer. It is never compared with `foldKey` and is in no vector.
  - `folder_fs/floor.rs:13` belongs to another subsystem.
  - `foldKey` has two consumers, both in pullClasses.ts (:163, :190), and no vector carries it.
  - The only `normalize('NF` in `src/ts/drive/sync` is pullClasses.ts:66.
- **Could the NFD step join pairs that the old fold kept apart and stop a valid library?**
  - Yes, but only in the ruled class. On every sampled input, F(k) = sig(NFC(W(k))). So F joins a and b exactly when W(a) and W(b) are canonically equivalent up to σ/ς.
  - The new joins are therefore:
    - a case pair before a combining mark where only one case has a precomposed form (J̌/ǰ, W̊/ẘ, and so on);
    - final sigma.
  - MC-15632 rules both.
  - A library holding such a pair within its target keys, or between a target key and a local key (rule 3), now stops before `pull_begin` with the item-18 way out (MC-15342). One over-stop against NTFS exists: decomposed `J`+U+030C against precomposed U+01F0, which NTFS keeps apart (r1 NTFS table, row 4). It is a normalization pair, and MC-15345 rules those to stop on every desktop.
  - No key becomes unreadable or unaddressable. The fold only compares keys: it is never persisted and never builds a path.
  - A library whose keys are in mixed Unicode forms but contain no such pair is unaffected.
- **No pull that succeeds today stops, except in the ruled cases.**
  - Each new CANNOT replaces a write that fails today. Executed on Windows (nulprobe sections 1 and 2):
    - under a `nul` segment, `create_dir_all(assets/nul)` returns Ok, but the temp write under it fails with os 3, so nothing lands;
    - `create_dir_all(assets/NUL/y)` fails with os 3.
  - Under a file, the r1 p1 run (executed) gives `create_dir_all` 183.
  - The new stop that replaces a working write is the unlisted dangling link at the key, which MC-15630 rules.
  - Behaviour as today: a live link to a folder as an ancestor (nulprobe section 5: `metadata(ld)` is a dir, so ABSENT) and a live link at the key (listed, never probed).
- **Windows error-kind assumptions.** Executed (nulprobe):
  - through a file at depth 1 and 2: NotFound os 3;
  - `assets` a file: os 3;
  - `nul` metadata: os 1 Uncategorized;
  - `absolute(assets/nul)` = `\\.\nul`, and `absolute(assets/nul/x.png)` is not a device form, which is why the check must cover ancestors (M8);
  - dangling dir link: `symlink_metadata` reports a link, and `metadata` gives NotFound os 2, so CANNOT;
  - file link as an ancestor: `metadata` is a file, so CANNOT.

  All of these map onto the plan's rules.
- **A4 (persisted GC).**
  - `cleanup_stages` deletes nothing over ReadFailed, Damaged or Newer (stage.rs:301-306). It skips links through `DirEntry::file_type` (stage.rs:313).
  - `decode_base` gives Damaged for another folder's id and Newer for `v>1` (base.rs:611-627). The record lives at `dir.join(base_file_name(folder))`, in the same directory for every folder (base.rs:667-678).
  - One folder is bound per app (record.rs:366-387), and pick and forget are busy during a run (record.rs:17-19).
  - The plan's call site, after `stop_newer` and the phase check, is sound (push.rs:1585-1608).
  - Mutants M17 to M24 each have a D3 or D4 arm that kills them. M24: a link at `sync-stage/<id26>` read as a dir would let `read_dir` follow it and `remove_dir_all` an outside child. D3's link arm asserts that the child stays.
- **A2.** `publish` flushes only the snap directory (stage.rs:240-251). The plan adds the three ancestors, and the order is right as written. D1 does not pin the create-then-flush order (E2).
- **Red-before-green.**
  - **Pure rows, executed (rows.mjs):** R2, R2c and R2d's second arm fail on the base fold; R2b's guards pass on the base.
  - **Native rows, by reasoning from pull.rs:419-427:**
    - K1: the base answers ABSENT;
    - K2: the leaf gives NotFound, so ABSENT;
    - K3: the base answers FILE;
    - K6: the base gives a whole-request `Io`, because `assets/nul` gives os 1, which matches the executed `symlink_metadata(assets/nul)`.
  - **Other rows, by reasoning:**
    - K7 and K7b: the old map and model give 0 or `'absent'`;
    - D1: no parent flush on the base;
    - D3: nothing outside the bound folder goes on the base.
- **Windows-only rows against Linux CI.**
  - K6 and the Windows arms of K2, K3, K4 and D3 run only on the session host. The plan says so (I6).
  - K1, including its deep arm, has no `cfg` gate and runs in CI.
  - M6 is killed only on Linux, and the plan requires a WSL or CI mutant-branch run, naming which.
  - The existing `cfg(target_os = "linux")` cannot-hold row (tests_pull.rs:866-876) is a leaf case and is unchanged.

## Evidence

The snapshot is the worktree `C:\Projects\RisuAI\.claude\worktrees\sync4af` at d0b2c0119. Its only untracked files are the plan and `Agents/mc/sync4af.md`. Toolchain: rustc 1.98.1 (stable-x86_64-pc-windows-msvc). Node: v24.19.0. Host: Windows 11 10.0.26300, C: NTFS.

### Source read (reasoning)

- pull.rs:303-338 (`run_stage_objects`), :400-445 (the probe).
- push.rs:798-822 (`AssetEnv`, `asset_path`), :1585-1608 (`run_recover`).
- asset_batch.rs:141-158 (`guarded_asset_path`), :400-405 (`route_key`), :961-996 (listing).
- stage.rs:48-58 and 183-252 (stage directories, `publish`), :301-324 (`cleanup_stages`).
- base.rs:456-459 (`pull_snap`), :597-690 (`BaseState`, `BaseStore`).
- record.rs:1-19, :362-387 (`bind`).
- durable_write.rs:124-153 (`FileOps`).
- tests_stage.rs:36-107, :317.
- tests_pull.rs:763-888.
- tests_vectors.rs:829-926, :1027-1061.
- pullClasses.ts (whole file).
- pullClasses.test.ts:100-262.
- syncNativeFake.ts:120-209, :789-790.
- syncVectors.test.ts:948-952, :1026-1062.
- syncPullRows.test.ts:140-199, :846-1009.
- syncNativePull.test.ts:471-477 (via Grep).
- Grep enumerations:
  - `foldKey|workspacePathKey` over `src`: 25 lines (COMPLETE for that pattern);
  - the Rust lowercase and normalization pattern over `src-tauri/src`: 21 lines, none under `sync_folder`;
  - FolderModel users over `src/ts/drive/sync/tests`: 35 lines;
  - "under a file" shapes: 4 lines. This is PARTIAL as a search for every row that holds a key under a local file: it matches by name only, which is why the plan's own K8 instruction to list each changed row still applies.

### Executed (commands and results)

- `node g1r2scratch\foldcheck.mjs`: 47,774,764 inputs checked:
  - 1,112,064 code points, each in three contexts;
  - 15,500 cased or decomposable code points × 2,543 marks;
  - 15,500 × 18 × 18 two-mark orders;
  - 72 final-sigma contexts.

  Results: `F !== sig(NFC(W))` 0, and `F !== MN2` 0.
- `node g1r2scratch\rows.mjs`:
  - W fails R2 (both arms), R2c (both arms) and R2d's second arm;
  - F passes all rows;
  - M11 fails R2 and R2d's second arm;
  - M12 fails R2c;
  - M13 fails R2d's first arm;
  - MN1 and MN2 pass all rows.
- `cargo run` of `g1r2scratch\nulprobe` with root `g1r2scratch\run1`, which the program deleted afterwards. Output as quoted under "Answers" (sections 1 to 5).
- `gh issue view 2778..2781 --repo yor42/RisuTanium`: all four are OPEN, and their bodies match the plan's scope. #2778 names the writer-temp ancestor and the dangling link, and the walk covers both. #2779 names ſ and ı: NTFS keeps both apart (r1 p1 out.txt section C), and F keeps them apart too.
- I read the designer's scratch outputs `probe\out.txt` and `probe\out2.txt` and did not rerun them.

### Not run

`cargo test`, vitest and `pnpm check` (Gate 1 has no implementation). Linux was not executed: the S1 closure on Linux and M6 rest on POSIX ENOTDIR semantics and the std mapping.

## Artifacts (scratch, outside every repository)

All under `C:\Users\yor42\AppData\Local\Temp\sync4af\g1r2scratch\`:
- `foldcheck.mjs`
- `rows.mjs`
- `nulprobe\` (Cargo project with `src\main.rs` and the `target\` build output; `run1\` was removed by the program)
- `issues.txt` (not written: the shell redirect failed, and the issue bodies were read from the console output)

This report is `C:\Users\yor42\AppData\Local\Temp\sync4af\gate1-r2.md`. No repository file was written, and no git or index operation was run.
