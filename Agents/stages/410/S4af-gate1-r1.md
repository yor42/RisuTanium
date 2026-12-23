[REJECT]

# Gate 1 r1: PLAN-S4af (#2778, #2779, #2780, #2781), opus-reviewer, 2026-12-23

## Summary

Reviewed `C:\Projects\RisuAI\.claude\worktrees\sync4af\Agents\stages\410\PLAN-S4af.md` (designer r1) against the source at d0b2c0119 (the worktree is clean apart from the untracked plan and `Agents/mc/sync4af.md`). Rulings: MC-15630..15632 and MC-15340..15348.

Two SUBSTANTIVE findings:
- **S1.** On Linux, the ancestor walk as specified turns the K1 deep arm (`assets/f.png/y/z.png`) into a whole-request `io`. The plan maps `NotADirectory` from the second `symlink_metadata` call to `Io`.
- **S2.** Premise P3 is refuted by execution. NTFS joins key pairs that differ only in the case of a base letter followed by a combining mark (for example `J`+U+030C against `j`+U+030C). The MC-15345 fold misses these pairs, and so does MC-15632's ς→σ fold. Residue 6 is therefore not closed, and MC-15632's stated purpose ("names Windows stores as one file stop the pull") is not met. A strict-superset fold that closes these pairs exists, but it changes the MC-15632 formula, so the maintainer has to decide.

The A4 GC design and its order inside `run_recover`, the A2 flush order, the device-name check and the Windows error-kind premises all hold against the source and the toolchain (details under Evidence). The EDITORIAL items concern test-platform coverage, ownership lists, commit-level greenness and record wording.

Blocking caveat: the token is [REJECT] because of S1 and S2. S2 needs a maintainer answer (Maintainer questions, item 1) before the fold part of Stage B can be built.

## Findings

### S1. SUBSTANTIVE: on Linux, the ancestor walk answers `io` for a key two levels under a file

- Classification: defect. Follow-up class: fix-in-this-PR. Plan-level: yes (Approach, Stage A, A1 step 3).
- Governing contract: MC-15630 and plan I2. A key whose path runs through a file stops as `cannot-hold` for that key alone. Today the base answers ABSENT for that key, and the new stop must not become a whole-request `io`.
- Input: Linux, with `assets/f.png` a regular file, a probe of `assets/f.png/y/z.png` (K1 deep arm).
- Predicted outcome under the plan text:
  - The leaf `symlink_metadata` gives ENOTDIR, which is `NotADirectory`, so the walk starts.
  - At the nearest ancestor `assets/f.png/y`, `fs::metadata` gives `NotADirectory`, so the plan's step 3 bullet 1 "checks `symlink_metadata`".
  - `symlink_metadata(assets/f.png/y)` also gives ENOTDIR. Step 3 bullet 2 maps only `NotFound` to "continues upward" and maps "any other error" to `Io`.
  - Result: `Err(Io)` for the whole request, not CANNOT.
  - Windows is not affected, because the same lookups answer NotFound os 3 there (scratch `out.txt` section A).
- Expected: the walk continues upward to `assets/f.png`, where `fs::metadata` gives Ok(file), and the key answers CANNOT.
- Evidence:
  - PLAN-S4af.md:40-43 (the step 3 bullets).
  - pull.rs:423 already treats `NotADirectory` like `NotFound` at the leaf.
  - On Unix, std maps ENOTDIR to `NotADirectory`. On Windows, ERROR_DIRECTORY maps to `NotADirectory` (toolchain 1.98.1, `library/std/src/sys/io/error/windows.rs:52`), so either platform can return it.
  - This is reasoning: ENOTDIR from `lstat` on a path through a file is standard POSIX. Linux was not executed here.
- Scope: Linux desktop. PR CI runs Rust on Linux only, so K1 would go red in CI and the coder would have to depart from the plan.
- Closure condition: step 3 bullet 2 reads "`NotFound` or `NotADirectory` continues upward", and K1's deep arm is asserted on Linux and on Windows. The plan also states what `fs::metadata` errors other than NotFound and NotADirectory answer: `Io`, or `InvalidFilename` to CANNOT, chosen explicitly (see E6).

### S2. SUBSTANTIVE: P3 is refuted. NTFS joins base-letter-plus-combining-mark pairs that both folds miss, so residue 6 is not closed.

- Classification: defect. The plan's premise P3, the S5 scenario, the records text "(d) residues ... 6 ... closed by S4af" and MC-15632's stated rationale ("so names Windows stores as one file stop the pull") are false for these inputs. Follow-up class: fix-in-this-PR (correct the premise, and get a maintainer decision on the fold or a recorded acceptance of the narrowed residue). Plan-level: yes (Premises P3, Approach Stage B, Invariant I3, Records (d), Q3).
- Governing contract: MC-15343 and MC-15345 as amended by MC-15632. Two target asset keys that a desktop volume stores as one file stop the pull before it writes. The plan claims that only Final_Sigma separates NTFS from the MC-15345 fold.
- Why the scan missed them: the designer's scan (p3.rs, fold.mjs) tests single code points `q{x}q` against their single-character case partners. It never tests a base letter followed by a combining mark, where NFC composes only one of the two cases.
- Executed evidence:
  - **NTFS behaviour (C:, Windows 11 26300).** `[IO.File]::WriteAllText` of `qJ\u030Cq.png`, then `[IO.File]::Exists` of the other name:

    | Created | Looked up | Same file |
    |---|---|---|
    | `004a 030c` | `006a 030c` | True |
    | `0057 030a` | `0077 030a` | True |
    | `0054 0308` | `0074 0308` | True |
    | `004a 030c` | `01f0` | False |

  - **The folds (node v24.19.0, Unicode 17).** Both the MC-15345 fold `normalize('NFC').toLowerCase()` and the planned fold (plus ς→σ) give different names for these pairs:
    - `J\u030C` (`4a 30c`) against `j\u030C`, which NFC composes to U+01F0;
    - the same holds for W/w+U+030A, Y/y+U+030A, H/h+U+0331 and T/t+U+0308.

    Script: `g1scratch\nfc.mjs`.
  - **Bounded scan (node, `g1scratch\markscan.mjs`).** I took every pair the designer's own NTFS scan recorded as joined (`probe\out3.jsonl`, `joined:true`) and appended each combining mark U+0300..U+036F to both sides. NTFS compares per code unit and the mark is identical on both sides, so each such pair is joined by NTFS. Of 214,928 tested sequences, the planned fold misses 95 ordered pairs. Examples: `J/j+030C`, `H/h+0331`, `T/t+0308`, `T/t+0344`, `W/w+030A`, `Y/y+030A`, `Ĥ/ĥ+0331`, `Ȟ/ȟ+0331`, and Greek `Α/α+0342`, `Ρ/ρ+0313`, `Ϊ/ϊ+0301` and similar.
- Predicted outcome: a target holding both keys of such a pair passes step 1.6a. On Windows, the second write's rename replaces the first file, so one asset's bytes are lost or swapped, silently. This gap already exists at the base and is not introduced by the plan. The plan, however, records it as closed.
- Scope: Windows desktop pulls. The keys are rare (most asset keys are content hashes or UUIDs, PLAN-S4a.md:1030), but the outcome is silent data loss.
- A fix exists:
  - The fold `k.normalize('NFD').toLowerCase().normalize('NFC').replaceAll('\u03C2','\u03C3')` misses 0 of the 95 pairs.
  - In a sampled check over 2,284,416 keys (every BMP code point × 12 marks × 3 tails, `g1scratch\superset.mjs`), it satisfies A(k) === A(W(k)), where W is the MC-15345 fold. That makes it a superset of W on the sample. This is sampled, not proven.
  - The fold differs from MC-15632's literal formula, so it needs the maintainer.
- Closure condition, either:
  - (a) The maintainer amends MC-15632 to a fold that joins these pairs, for example the NFD, lowercase, NFC, ς→σ fold, and the plan adds:
    - a reproducer row in pullClasses.test.ts: `assets/J\u030C.png` against `assets/j\u030C.png` stops as `fold`, and the base does not stop it;
    - a superset guard row covering the R2b pairs plus a decomposed/precomposed pair;
    - mutants for the NFD step;
  - or (b) P3, S5, I3's commentary and records item (d) are corrected to say that residue 6 is narrowed, not closed, with the pair class named, and the maintainer records acceptance of the remaining residue (known-limitation needs a recorded acceptance).

### E1. EDITORIAL: two link rows are `cfg(unix)` only, although links work on the Windows mutant host

- K4 (an ancestor link to a real folder stays ABSENT) is `cfg(unix)`, and it is the only killer of M2. The D3 link arm (`sync-stage/<id>` as a link) is also `cfg(unix)`.
- The plan runs Rust mutants on the Windows session host, and on Linux only "if available" (PLAN-S4af.md:176). M2 and any link-following mutant of `cleanup_other_stages` would then survive on Windows.
- Directory links do work on this host: p1 made a file link and a dangling dir link (`out.txt` section D), and p2 made dir links (`out2.txt` section F).
- Suggested: give K4 and the D3 link arm the K2 pattern (`symlink_dir` on Windows; print and return if link creation fails), and add a mutant "file type read through `fs::metadata` (follows links)" with D3's link arm as its killer.

### E2. EDITORIAL: the unconditional `fs::remove_dir` of the folder directory also runs over a Damaged, Newer or ReadFailed record

- PLAN-S4af.md:57-58 runs `cleanup_stages` (which deletes nothing over those states, stage.rs:302-306) and "then `fs::remove_dir` the folder dir" with no state condition.
- An empty `sync-stage/<id>` under a Newer record would go. That contradicts the plan's own "deletes nothing over Damaged, Newer or ReadFailed" and one of the brief's named failure scenarios.
- The impact is one empty directory, no data, hence EDITORIAL.
- Suggested: call `remove_dir` only when the record state is Missing or Ok, and add a D3 arm (an empty `j/` folder directory under a `v:2` record stays).

### E3. EDITORIAL: S2 and MC-15630 say "the key itself is a link" stops, but a live link at a key is listed and never probed

- `probeSetOf` probes only target keys that the local listing does not hold (pullClasses.ts:87-89). The Tauri listing lists a symbolic link while it resolves, whether it points to a file or a folder (asset_batch.rs:983-986).
- A live link at the key is therefore a local key, is not probed, and the pull's `fs::rename` replaces the link as it does today: `out2.txt` section F, "MoveFileEx" arm is `fs::rename`, ok for file and dir links, live and dangling. This is harmless, because the link is replaced and its target is not touched.
- Only a dangling link at the key, which is unlisted, reaches the new CANNOT. K3's live-link arms are probe-level guards only.
- Suggested: word S2, the risk paragraph and the Stage C records as "an unlisted link at the key (a dangling one)". A live link is listed and replaced as today.

### E4. EDITORIAL: files and rows the Expected files table omits

- `src-tauri/src/sync_folder/tests_vectors.rs`:
  - the folderCases case name at :889, which Stage A renames;
  - the `probe_replies` case name "folder, folder, file, absent, absent" at :839, whose 5th answer becomes 3.
- `syncVectors.test.ts:1026/1030`: the test title and the hard-coded `[... 'absent', 'absent']` expectation.
- `syncNativePull.test.ts:477`: the existing fake row expects `'absent'` for `assets/f.png/x.png`. The FolderModel change flips it to `'cannot-hold'`, and it should be listed as an edit.

### E5. EDITORIAL: commit A regenerates vectors that the TS consumer in commit B fails on

- After commit A, `rust.s4a.folderCases` carries answer 3 for `assets/f.png/x.png`, but the commit-A consumer maps only `{absent:0,file:1,folder:2}` (syncVectors.test.ts:1058), and the old FolderModel answers `absent`. The `replies.probe` decode expectation at :1030 also fails.
- Commit A is therefore red for TS until commit B lands.
- Suggested: either move the three consumer edits and the FolderModel ancestor rule into commit A (they are test-only), or state in the plan that commit A's Gate 2 runs the TS consumer only after B.

### E6. EDITORIAL: two gaps in the walk specification

- (a) "stopping before the asset base" does not say whether `<base>/assets` itself is checked. It should be checked: the walk runs up to, but not including, `env.base` (the app data directory).
- (b) Step 3 bullet 1 gives no answer for an `fs::metadata` error other than NotFound or NotADirectory. Step 1 catches `nul`, so the gap is mostly unreachable, but it should be stated, normally as `Io`. Under M8, `fs::metadata(assets/nul)` gives os 1, and K6 still fails, so the kill holds either way.

### E7. EDITORIAL: S6 wording

S6 says "the snap directory and its three ancestors are flushed" before the first publish. The design flushes the three ancestors before `stage_all`. The snap directory itself is flushed by `publish` after the first rename (stage.rs:250). The design is right; the scenario text should match it.

## Maintainer questions

1. (From S2, policy-conflict) MC-15632 fixes the fold formula as NFC, lowercase, then ς→σ. NTFS also joins pairs that differ only in the case of a letter before a combining mark, where only one case has a precomposed form (`J̌`/`ǰ`, `ẘ`, `ẙ`, `ẖ`, `ẗ` and Greek forms; 95 ordered pairs in a bounded scan). Two options:
   - (A) Amend MC-15632 to NFD, lowercase, NFC, then ς→σ. In a 2.28M-key sample it joins every pair the old fold joins and these pairs too.
   - (B) Keep MC-15632 as written and record the remaining residue as a known limitation.

No other open policy choice.

## Non-blocking improvements (advisory)

- K8 adds `store` to the `folder` reason for a target key under a listed local file (both the probe and rule 3 fire). The stop is unchanged. If a later UI renders reasons, "store" for a pair the user can resolve by removing the local file may read oddly. The alternative is to exclude from the probe set any key that has a listed local key as a prefix. Benefit: cleaner reasons. Cost: one more filter and its row.
- Over-stop corner: on Windows, a key with a `nul` segment whose full path exceeds MAX_PATH is written today through std's verbatim `\\?\` conversion as a real file. The new `std::path::absolute` check (GetFullPathNameW on the non-verbatim path) would stop it. Negligible. A known-limitation line is enough.
- A2 flushes three directories on every `stage_objects` request. `write_durable` flushes only the ancestors it created (`missing_ancestors`, held_file.rs:337-361). Matching that would cut flushes to the first request per snap. The cost of keeping it as planned is small, and the design is correct either way.

## Simpler path (MC-777, advisory)

- Probe walk: a single-primitive walk removes S1's error-kind fork:
  - per ancestor, nearest first, use `symlink_metadata` only:
    - Ok(dir) answers ABSENT;
    - Ok(other, not a symlink) answers CANNOT;
    - `NotFound` or `NotADirectory` continues upward;
    - any other error is `Io`;
  - only for Ok(symlink), call `fs::metadata`: dir answers ABSENT, anything else (dangling included) answers CANNOT.

  This is one call per ancestor except at links, and needs no second classification. The complexity comes from mixing follow and no-follow lookups, not from the subsystem's structure.
- A4: none found. Reusing `cleanup_stages` per folder with its own record is the smallest correct mechanism.
- Fold: S2's NFD, lowercase, NFC fold is no more complex than the planned one and removes the base-plus-mark class. The ruling is the maintainer's.

## Previous-round rebuttals

None (round 1).

## Accepted limitations checked (not findings)

- Residues 1, 4 and 5 (PLAN-S4a.md:1035, 1045-1047) stay named limitations per P8. Their invariants are unchanged by this plan, and no reopen trigger has fired.
- Win10 device names and macOS/APFS fold are UNCERTAIN and declared out of scope with reasons. Acceptable.

## Evidence

All results come from the worktree `C:\Projects\RisuAI\.claude\worktrees\sync4af` at d0b2c0119 (untracked: the plan and `Agents/mc/sync4af.md` only), the toolchain rustc 1.98.1 (stable-x86_64-pc-windows-msvc), node v24.19.0 (Unicode 17), and the C: NTFS volume on Windows 11 10.0.26300.

### Verified from source (reasoning, file:line)

- **Probe today.** pull.rs:419-427 (leaf `symlink_metadata` only; `NotFound` and `NotADirectory` answer ABSENT; `InvalidFilename` answers CANNOT; anything else is `Io`). `asset_path` and `guarded_asset_path` are at push.rs:817-822 and asset_batch.rs:141-158.
- **Probe consumers.** `probeTargetKeys` maps only `folder` and `cannot-hold`; `file` is ignored (pullClasses.ts:105-111). `probeSetOf` excludes listed keys (pullClasses.ts:87-89). The only caller is syncPull.ts:434-437, and reasons travel in the abort detail only. No other `pullProbeKeys` consumer exists in production (Grep over `src`, 3 production hits: pullClasses.ts, syncNative.ts, syncSession.ts COMMANDS).
- **Rust fold mirror.** None in `sync_folder`: a Grep for `to_lowercase` found none there. folder_fs/floor.rs:13 already uses `to_lowercase().replace('ς','σ')` for a different subsystem. foldKey has two consumers, pullClasses.ts:163 and :190. The fold is not in any vector, so there is no Rust lockstep for it.
- **`cleanup_stages` (I4).** stage.rs:301-319:
  - keep comes from `pull_snap()` for Ok, None for Missing, and nothing is deleted for other states;
  - `DirEntry::file_type().is_dir()` filters out links;
  - `remove_dir_all` runs per child.

  `BaseStore::read` and `decode_base` are at base.rs:611-627 and 684-690: Newer for `v>1`, Damaged for another folder's id, ReadFailed for read errors. No production code deletes a base record (Grep `record_path()`: read and write only). Forget keeps the record (tests_session.rs:194-213). One folder is bound (record.rs:366-386). Pick and forget answer busy during a run (record.rs:17-19). Single instance is at lib.rs:981.
- **`run_recover` order.** push.rs:1585-1608: `load_base`, then `stop_newer` and the phase check, then table, temp and stage cleanup inside one block. A call placed after `cleanup_stages` at :1607 runs only after both checks pass. D4 kills M22.
- **A2.** `publish` flushes only the snap dir (stage.rs:240-252). `stage_envelope` calls `create_dir_all` per object (stage.rs:192). `FileOps` has `create_dir_all` and `sync_dir` (durable_write.rs:135,140). RecOps logs `sync_dir` without a path today (tests_stage.rs:93-94), so D1 needs the planned extension.
- **Windows std (toolchain source).**
  - `std::path::absolute` calls `GetFullPathNameW` unless the path is verbatim (sys/path/windows.rs:185-209).
  - Error kinds (sys/io/error/windows.rs:25, 30, 52, 65):
    - ERROR_PATH_NOT_FOUND maps to NotFound;
    - ERROR_INVALID_NAME and ERROR_BAD_PATHNAME map to InvalidFilename;
    - ERROR_DIRECTORY maps to NotADirectory;
    - ERROR_FILENAME_EXCED_RANGE maps to InvalidFilename.
- **Rename.** The asset write uses `rename_with_retry`, then `ops.rename`, which is `fs::rename` (durable_write.rs:267-268, 316). That is p2's "MoveFileEx" arm, so dir links at a key are replaced (out2.txt F).
- **#2781 row list.** It matches the issue body (gh issue view 2781): MA19-j to T1, ENAMETOOLONG-d to K5, MA21-g to T3, MA21-i to T4, MA82-c to T5, the TS empty family to T6, MA110 to T7 (S4a-gate2-2-r3.md:42-46,187 X7), Layout and S4-RANGE to records (a) and (b). The other survivors in S4a-mutants-1b and -2 are already covered in source: MA102 at syncPullRows.test.ts:1727/1860, the range fallback at tests_pull.rs:1052, and PROBE_CANNOT=3 in `limits.probeAnswers` at syncVectors.json:917.
- **Vectors.** The producer is tests_vectors.rs:829-840 and 852-926. Committed `folderCases` and `replies.probe` are at syncVectors.json:889-909 and 989-1001 (`reply 0202010000`). The consumer is syncVectors.test.ts:1026-1062. The K7 red-before-green holds: under the old FolderModel, `assets/f.png/x.png` maps to code 0 against a regenerated 3.

### Executed (commands and results)

- Read the designer's scratch outputs (not re-run): `probe\out.txt` (sections A to D), `probe\out2.txt` (E, F), `probe\err3.txt` ("tested 2351"), `probe\p3.rs` (single-code-point pairs only), `probe\fold.mjs`. They confirm:
  - P1: os 3 NotFound through a file; 183 from `create_dir_all`;
  - P2: only `nul`, `NUL`, `nul ` and `nul.` map to `\\.\`; `nul` metadata is os 1 Uncategorized;
  - P4: rename over links;
  - NTFS joins Σ~σ but not ς~σ or ς~Σ (out3.jsonl lines 507, 537, 538).
- `node g1scratch\nfc.mjs`: the six decomposed pairs and both folds (output under S2).
- The PowerShell NTFS check in `g1scratch\ntfs\`: three True and one False (table under S2). The files were deleted after each check.
- `node g1scratch\markscan.mjs probe\out3.jsonl`: 214,928 tested; 95 misses for the planned fold; 0 for the NFD, lowercase, NFC fold.
- `node g1scratch\superset.mjs`: 2,284,416 checked; 0 cases of A(k) !== A(W(k)).
- `gh issue view 2778..2781 --repo yor42/RisuTanium`: all four are OPEN, and their bodies match the plan's scope.

### Not run

`cargo test`, `pnpm check` and vitest: Gate 1 has no implementation. Linux was not executed (S1 is reasoning from POSIX semantics and the std mapping).

## Artifacts (scratch, outside every repository)

All under `C:\Users\yor42\AppData\Local\Temp\sync4af\g1scratch\`:
- `nfc.mjs`
- `markscan.mjs`
- `superset.mjs`
- `ntfs\` (empty directory; the test files were removed)

This report is `C:\Users\yor42\AppData\Local\Temp\sync4af\gate1-r1.md`. No repository file was written.
