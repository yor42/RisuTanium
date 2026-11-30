[EDITORIAL]

# Gate 1 plan review, #1033 Rust Slice 1 (plan r3), opus-reviewer, round 3 (remediation re-check)

## Summary

I reviewed plan r3 at `C:\Projects\RisuAI\.claude\worktrees\1033-slice1-plan\Agents\stages\1033\PLAN.md` (53,725 bytes, 341 lines). The worktree is at origin/main `6e4ca5df1`, and its only untracked files are `Agents/mc/1033.md` and `Agents/stages/1033/` (from `git log -3` and `git status --short`).

- Round 2 finding 1 (fold groups) is CLOSED. The sequential default and the workers branch both keep JS-route parity within the page's `foldAssetKey` groups. T4, TG1 and TG2 bite on the defect, and the mutants M34, MG1 and MG2 can each be killed.
- Round 2 editorials 2-6 are all applied.
- The r3 edits bring no new SUBSTANTIVE defect, and they reopen nothing that rounds 1-2 closed.
- The mechanism-reconsideration paragraph is sound.
- Seven EDITORIAL findings follow. None of them blocks. Each is a wording or test-design tightening that the implementing stage can absorb. One of them (finding 1) rests on an executed check.

This round breaks the run of SUBSTANTIVE rejections, so no advisor escalation is triggered.

## Round 2 closure

| R2 finding | Status | Evidence |
|---|---|---|
| 1 SUBSTANTIVE: workers group by `route_key` without NFC | CLOSED | See "Finding 1 closure detail" below. |
| 2 EDITORIAL: arm/launch order and launch criterion | APPLIED | SP1 now logs timestamps and actions, with a decidable SP1-inverted branch offering options (i) and (ii) (PLAN.md:57-59). The GET_CONTENT criterion is in PLAN.md:74, and non-GET_CONTENT launches neither bind nor consume the arm. K1 adds the CREATE_DOCUMENT case and the look-back case (PLAN.md:217), and M44 is added (PLAN.md:259). See finding 5 for T1c's kill condition, and finding 6 for one wording gap. |
| 3 EDITORIAL: pre-PONR order, judge, names | APPLIED | Order: PLAN.md:104 and I5 (PLAN.md:149). No-judge rule: PLAN.md:99 and I4. Precondition: PLAN.md:99. Name source: PLAN.md:98. TJ1 and MJ1 are added. Against source: `createRestoreAssetPipeline` returns null unless the mode is raw/b64 and the store kind is `tauri` (backuplocal.ts:555-568). The Tauri judge is built only when `exportTauriPieceSource()` is non-null (backuplocal.ts:2541-2547). It gets no `touch`, so `kept()` returns true (binAssetHeld.ts:189-198). `exportTauriPieceSource` only reads (assetPieces.ts:50-62). `judgeStreamed` tests size, then bytes (binAssetHeld.ts:237-250). The plan's equivalence with `compare = observe && listedSize === dataLength` holds. |
| 4 EDITORIAL: close on a copying job | APPLIED | Close is refused with `busy` while copying, and the callers are named (PLAN.md:91). Also I10, S12, T12, MX1 and risk 14. |
| 5 EDITORIAL: T10 closing `fstat` hook | APPLIED | The check is recorded on a fake `RangeSource` (PLAN.md:200), and M16 covers both points. |
| 6 EDITORIAL: citations | APPLIED | Checked in source: KeepAliveService.kt:147-149 is `enterStopTap`, and 262-271 is `syncStoppingTimer`. `src/ts/importSource.ts:269-278` is `openDesktopImportSource`. |

Rebuttals: the plan made none in r3, so there is nothing to mark ACCEPTED or NOT ACCEPTED. The r3 disposition of finding 1 adopts my own round 2 form. Its note that Rust does not check `group` is ACCEPTED: a wrong id can only reorder writes inside the page's own key set, and every key still passes `prepare_put` (I2).

### Finding 1 closure detail

**JS route (source).** The JS route serialises fold collisions in file order:
- `add` folds with `foldAssetKey`. If the assembling batch holds the fold, it flushes first, then waits for any flight holding that fold (assetBatchPipeline.ts:335-344).
- `streamBeside` does the same (assetBatchPipeline.ts:444-460).
- `foldAssetKey` is NFC, upper, lower, NFC (assetBatchPipeline.ts:103-105).

So the last fold member in file order is the one that stays.

**Sequential default.** One thread writes in plan order, and plan order is file order (the routing loop runs in file order, backuplocal.ts:2643-2677). The last member is therefore renamed last on any file system. This is parity.

**Workers branch.** `group_queues` keys by the page's `group`. Workers pull whole groups and write each group in plan order (PLAN.md:107). That is the existing `write_entries` shape, with `route_key` replaced as the key (asset_batch.rs:303-316 groups by `route_key` through a `HashMap`, and 328-347 has each worker pull a whole group and write it in input order). Members of one page fold group never split across workers, so this is parity too.

**Rust needs no Unicode code.** `unicode-normalization` is absent from the main checkout's `src-tauri/Cargo.lock` (grep count 0, executed). The worktree has no lock.

**Guards and mutants.** Reasoned; nothing built.
- T4 kills M34. Without the NFC steps, the NFD form keeps U+0065 U+0301 while the NFC form stays U+00E9, so the pair splits into two groups. Without the case fold, the case pair splits. Both break T4's "share one group" assertion.
- TG1 kills MG1. Reversed plan order leaves the earlier member's bytes in the merged file, and the fixture rule gives the two members different bytes (PLAN.md:228). TG1 also asserts rename order.
- TG2 kills MG2 deterministically. Under `route_key` the NFC and NFD forms differ, which is TG2's precondition assert, so they land in separate queues.
- On the defect itself (workers keyed by `route_key`), TG2 fails. TG1 on workers is nondeterministic; finding 3 covers that.
- T5's expected bytes are now defined for each host fold group. See finding 2 for the probe.

## Findings

### 1. EDITORIAL: risk 13 and I13 overstate how far `foldAssetKey` folds (known-limitation; "Risks" 13, I13)

- **Observation (executed, node):** `foldAssetKey('\u00DF')` gives U+0073 U+0073, and `foldAssetKey('\u1E9E')` gives U+00DF, so the two are DIFFERENT. Unicode case folding, both simple and full, merges ß and ẞ.
- **Unverified:** whether APFS merges that pair. No macOS host was available.
- **Consequence:** risk 13's "`foldAssetKey` folding at least as much as APFS" and I13's "on any file-system fold" are too wide.
  - Where a file system merges two keys that the page fold keeps apart, the workers branch writes them in no defined order.
  - The JS route does exactly the same. Its pipeline uses the same fold, so its flights for such keys run in parallel.
  - The parity rule, which is defined by `foldAssetKey` groups, still holds, and the sequential default stays deterministic.
  - The producer writes hash-like names, so such pairs occur only in hand-made names.
- **Smallest correction:** in risk 13 and I13, say "for any file-system fold no wider than `foldAssetKey`". Add: "a pair the file system merges beyond it (possibly ß/ẞ on APFS) is unordered on the JS route as well; the sequential default writes it in plan order".

### 2. EDITORIAL: T5's host probe generalises from ASCII and one NFC name (fix-in-this-PR; Required tests T5)

T5 probes with `Aa`/`aA` and one NFC/NFD name, then applies the result to every multi-member group (PLAN.md:193). NTFS case-insensitivity follows its own upcase table. If the vectors' case pair is not ASCII, or is a pair that `route_key` merges but NTFS does not (for example ſ/s, which `foldAssetKey` merges, as executed), then the expectation is wrong and T5 fails on correct code.

**Correction:** for each multi-member group, probe with that group's own member keys: write the first, then stat the others.

### 3. EDITORIAL: TG1 on the workers branch does not test the wiring deterministically (fix-in-this-PR; TG1, MG2)

MG2 mutates `group_queues`, and TG2 tests the seam. A worker loop that bypasses the seam, or regroups by `route_key`, passes TG2, and TG1 then only fails by chance.

**Correction:** on the workers branch, give TG1's fake a rename hook that delays the lower-ordinal member of each fold pair. With correct grouping, the later member waits on the same worker and still lands last. With split routing, it lands first and TG1 fails every time.

### 4. EDITORIAL: TG1's in-memory fake and the compare read (Required tests TG1; Copy)

`FileOps` has no read method (durable_write.rs:124-155: `create_synced`, `create_empty`, `append`, `sync_file`, `rename`, `sync_dir`, `remove`, `sleep_ms`, `temp_name`, `create_dir_all`, `is_file`). If the plan's byte compare reads outside `FileOps`, a TG1 fold member with `compare` true reads the real disk, finds nothing, and falls to "any doubt writes". The test stays valid, but it silently skips the compare branch.

**Correction:** either name the compare read as a `FileOps` addition that the fake serves, or have TG1 use a plan whose fold members carry `compare` false.

### 5. EDITORIAL: T1c's kill condition for MA1 on the default branch (Required tests T1c; mutant MA1)

On the default branch, MA1 is "arm awaited before `input.click()`". The awaited variant still posts the arm before the click, so a bridge mock that replies at once lets T1c pass.

**Correction:** T1c's mock holds the arm reply pending, and T1c asserts that `click()` happened before the reply resolves. On SP1-inverted (i) it asserts the reverse.

### 6. EDITORIAL: wording and one citation

- S21 (PLAN.md:182) and the Security line (PLAN.md:158) say "after an arm". On SP1-inverted (ii), a GET_CONTENT launch up to 2 s before the arm is captured too. Add "or within the SP1-inverted (ii) look-back".
- PLAN.md:98 cites backuplocal.ts:2633 for the copy-time name. Line 2633 is the `backupFileChangedWhileReading` stop. The name is taken at 2636 (`const name = checked.header.name`).

### 7. EDITORIAL: the parity rule's "for every input ... same bytes" covers stopped imports too (known-limitation; Parity rule)

For `changed` and `sourceRead`, the outcome and message match and nothing is committed. The set of orphan assets already renamed can still differ:
- The native route checks `fstat` every 256 entries, while the JS route detects changes through header re-reads and slice reads.
- On the workers branch, higher ordinals in other groups may already be written when the stop comes.

Risk 9 (a same-name asset with different bytes is overwritten before the commit) then reaches a different key set. That is pre-existing in class, hash-named keys make it content-neutral in practice, and the aged sweep reclaims the orphans.

**Correction:** limit the bytes clause to imports that end `done`. For stopped imports, state that only the outcome, the message and the untouched profile are in parity.

## r3 changes: new-defect check (touched sections and cross-references)

- **Close refused while copying:**
  - No round 1 lifecycle closure is reopened. "An open supersedes a non-copying job" is unchanged. The reattach closes only pre-copy or terminal jobs. An importing page that throws mid-poll leaves a terminal job, which the next open supersedes. Its page flag holds the GC sweep off only until reload, which is benign.
  - A lost copy-invoke reply followed by a page close gets `busy` and has no effect. `writeMayHaveBegun` is already true, so no JS fallback follows.
  - The hung-read slot hold is recorded as risk 14.
- **Judge before routing:** it only reads (above), sits before `lockCancel` on the native route only, and leaves the JS order untouched (PLAN.md:104).
- **Launch criterion:** it narrows capture. A non-GET_CONTENT launch neither binds nor consumes the arm, so an export save picker cannot steal it.
- **`group` in the plan:** it is not checked by Rust. If `group_queues` takes the `HashMap` shape that PLAN.md:107 names, a hostile or garbage id cannot drive allocation. The memory bound's 20 B per entry absorbs a u32. Implementation note for Gate 2, not a finding: do not index a `Vec` by a raw page id.
- **Rounds 1-2 closures** (sweep exclusion, KeepAliveBridge stop guard, non-counted wake lock, TC1/T10/TU1, M4 equivalence): the r3 text does not touch them, and cross-references to them are consistent.

## Mechanism-reconsideration paragraph

Sound:
- The cause is correctly located: the optional branch borrowed `route_key`, which is weaker than `foldAssetKey`.
- The sequential default already preserves last-wins, which source confirms.
- The fix single-sources the fold on the page, in keeping with the mechanism's own principle.
- The two rejections' causes are unrelated: round 1 was lifecycle and guards, and round 2 was a parity edge in an optional branch.
- Moving names into Rust would duplicate the A0 container rules.

## Simpler path (advisory, MC-777)

None found beyond what the plan already adopts: the page-sent group id, and a single thread unless SP2 shows it is too slow. A single thread removes findings 1, 3 and the workers half of 7 outright.

## Evidence

Execution, 1 command: `node -e` evaluating the `foldAssetKey` body on ß/ẞ, é/e+U+0301, Aa/aA, ſ/s and U+212A/k. Results: DIFF, SAME, SAME, SAME, SAME. Node is the host's installed version (not recorded), and the body was copied from assetBatchPipeline.ts:104.

Grep (executed): `name = "unicode-normalization"` in `C:\Projects\RisuAI\src-tauri\Cargo.lock` gives 0. `src-tauri/Cargo.lock` is absent from the worktree.

Read (worktree `6e4ca5df1`):
- assetBatchPipeline.ts 91-111, 316-346, 436-466 (plus a grep for `flightHolding`/`foldAssetKey`/`maxStreams`)
- asset_batch.rs 256-351
- durable_write.rs 124-160
- binAssetHeld.ts 161-253
- backuplocal.ts 550-570, 2486-2560, 2625-2760
- assetPieces.ts 45-66
- backupContainer.ts (grep: `decodeEntryName` 117, `BACKUP_INDEX_SHORT_NAME_BYTES` 81, marker 36)
- KeepAliveService.kt 145-150, 260-272
- importSource.ts 268-279

Inputs: the plan (whole) and gate1-report-2.md.

Not re-verified, carried from round 2: the wry and Kotlin chooser lines, MainActivity, KeepAliveBridge, app_fs and the export_append citations. r3 does not change the facts behind them. APFS folding behaviour is UNCERTAIN, since no macOS host was available.

## Artifacts

`C:\Users\yor42\AppData\Local\Temp\risu-1033\gate1-report-3.md` (this file). No other file was written, and no repository file or index was touched.
