[APPROVE]

## Summary
Gate 2 (opus-reviewer) of #2511, worktree `filetools-fu`, `git diff 441e20a1c` (6 files, +324/-21; untracked Agents/mc/filetools-fu.md and Agents/stages/2511/ not reviewed as code). Changed contract: security boundary, the global read/write floor and bind-time `floor_dir`. Zero SUBSTANTIVE and zero EDITORIAL findings. Rulings applied: MC-14601 (product ruling, straddle refusal) holds; MC-14602 (scope cut) not used as a criterion.

## Findings
None. Attacked scenarios and outcome (source = worktree files):
1. Shape vs `.env.` early return: trees and shapes run before every leaf rule, Rust `floor.rs:99-104`, TS `folderFloor.ts:62-67`. Row `Google/Chrome/.env.example` = floor. Mutant (shape check moved after the leaf rules) KILLED in Rust (M5) and TS (n1), executed.
2. Case/Unicode fold: `read_floor` always uses folded tables (`floor.rs:95-96`); TS uses `denyPathKey` (NFC, lower case, sigma). Kelvin rows `.Kube/config`, `vault.Kdbx` pass on both sides. Entries are ASCII, so Rust/TS fold agree.
3. Non-fold vs fold bind: `floor_dir` takes spelled tables when `fold_case` is false (`floor.rs:152-161`). `x/Google` refused, `x/google` and `.SSH` allowed non-fold (consistent with existing I3). The always-fold mutant (M4) is KILLED by 4 dirs rows.
4. Straddle (MC-14601): only the trailing run is compared with a proper shape prefix (`floor.rs:160`). Any-component (M1), removed (M2), tail-not-head (M6) and window-removed (M3) mutants are all KILLED. A stored root is re-checked on every call (`commands.rs:290,331`; `grants.rs:710-713` maps FloorDir to Protected, nothing deleted). The SAF pick calls `floor_dir(&refs, true)` (`saf_tree/refuse.rs:102`).
5. False positives: `Google Drive`, `Documents/Google/Photos`, `Profiles`, `Default`, `gcloud`, `Google/Chromebook`, `myGoogle/Chrome` all ok (fixture rows and r21/SAF tests).
6. Rename-out bypass (renaming `Firefox` so `Profiles` escapes the shape, for example under a root at `Roaming\Mozilla`) is not reachable: move and delete are file-only (`write.rs:222` probe `Want::File`, `write.rs:237-238` kind check).
7. 8.3 or wrong-case spelling below the root: a read needs the final path byte-equal to the requested one (`walk.rs:190-194` NotExact), so a floored byte is reachable only through the exact on-disk name, which folds to the entry. W4 (8.3 pick) rests on `canonicalize` plus the canon-equality check (`roots.rs:441-443`). Reasoning, not executed.
8. Comments and test names checked against the code: accurate; no repository line numbers. CRLF is preserved in all 6 files (LF count equals CR count; no BOM).

## Evidence (executed, worktree snapshot as of 2026-12-22, uncommitted diff vs 441e20a1c)
- `cargo test --lib folder_fs`: 339 passed, 0 failed. `cargo test --lib saf`: 126 passed, 0 failed. Both match IMPL.md.
- `node node_modules\vitest\vitest.mjs run .../folderFloor.test.ts`: 174 passed.
- Pre-change reproducer: the new fixture run against `git show 441e20a1c:floor.rs` gives 64 mismatches, all floor or floor-dir rows that answered ok; no ok row fails. These are regression reproducers.
- My own Rust mutants, run on scratch copies against the full fixture (ops and dirs, `floor_dir` == `floor_dir_path`): the base copy has 0 mismatches. M1 has 3, M2 7, M3 6, M4 4, M5 1, M6 11 and M7 (`Microsoft Edge` dropped) 2. All KILLED.
- TS mutant n1 (scratch copy, node type stripping): 1 mismatch. KILLED. This confirms IMPL's account that its own N1ts "survived" reading was a flake.
- `tsc --noEmit --strict` on `folderFloor.ts` alone gave no errors in that file. Transitive files gave unrelated errors without the project config. The full `pnpm check` was not run; PR CI runs it.

## Open items (not findings)
- A6 / W1-W7 PC rows have not been executed (planned diagnostics, run by the orchestrator or a device runner).
- The wiki is still to be updated: `docs/wiki/Hybrid-Folder-Tools.md` line 76 says nothing about roots named Google/Microsoft/Firefox/.config/Roaming being refused. This is plan step 4 (optional, CI-skipped).
- Flatpak `config/mozilla` and the MC-14602 classes are recorded leftovers.

## Non-blocking improvements
- The share name of a UNC root sits inside the Windows `Prefix` component (`floor.rs:165-171`), so a share named `Google` whose root is `Chrome/...` is not seen by `floor_dir`. The same gap already existed for a share named `.ssh`. Benefit is marginal and the use is rare.

## Artifacts (scratch only, outside repository)
%TEMP%\g2b-2511\: gen.mjs, main.rs, cases.rs, floor*.rs, run_*.exe/.pdb, out_*.txt, tsmut.mjs, folderFloor_*.ts, tsc.txt, g2b-2511-fixture.txt (in %TEMP%), g2b-2511-cargo-*.txt, g2b-2511-vitest.txt (in %TEMP%). The worktree `src-tauri/target` build cache was updated by cargo test. No repository file, git index or snapshot was written.
