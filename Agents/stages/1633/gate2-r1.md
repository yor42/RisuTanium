[EDITORIAL]

# Gate 2 review, #1633 (T9 of #1619), worktree 1633-t9

## Summary
No substantive defect. Config change (one line) is safe; findings numbers reproduce. Two editorial inaccuracies in the findings doc.

## Evidence checked
- `git diff --cached --stat`: Cargo.toml (-1 line `tiktoken-rs`), findings doc, mc/1633.md, stages/1633/STAGE_HANDOFF.md. Only manifest in the tree is src-tauri/Cargo.toml (no workspace, no root Cargo.toml); Cargo.lock is gitignored (`git check-ignore`: .gitignore:54).
- Item 1: Grep `tiktoken[_-]rs` over the worktree (excluding node_modules): hits only in Cargo-free docs/Agents files; zero in src-tauri .rs, build.rs, tauri.conf, capabilities, src, .github/workflows. package.json carries `@dqbd/tiktoken` (JS, separate). No feature in `[features]` references it (`custom-protocol`, `measure` only). CONFIRMED unused. Lock (Cargo.lock.on) has tiktoken-rs 0.4.5 only as the declared dep; removal regenerates the lock at the next build.
- Item 2 (executed): reran `an.mjs` on the raw run files. Cold intent on 1922 (1863-2058) vs off 1884 (1853-1902); cold mark 1504 (1445-1610) / 1453 (1430-1468); cold mod 1023 / 1000; warm mark 1400.5 (1287-1661) / 1346.5 (1245-1473); warm mod 970 / 914.5; fcp cold 660/620, warm 768/716. All match the doc table (diffs -38/-51/-23/-54/-55/-40/-52). Ranges overlap in each row, as the doc says; the "small, direction consistent" wording is not an overclaim. APK SHA-256 recomputed: on 213886B8...F38C (85,747,022 B), off B711E540...ADD5 (212,480,798 B); equal to build result.json. ABAB order and device read-back hashes confirmed in A1/A2 and round logs (on r1, off r2, ... off r10).
- Item 3: tauri-2.12.7/tauri-utils 2.10.4/tauri-macros 2.7.6/brotli 9.1.5 in Cargo.lock.on. Registry tauri-2.12.x Cargo.toml: `compression` = tauri-macros/compression + tauri-utils/compression, in `default`. apk-1633-off `git diff` = only the tauri line (`default-features = false` + wry, common-controls-v6, dynamic-acl, x11, dbus, protocol-asset, devtools); apk-1633-on has no Cargo.toml change; both at 2afae710e, only the same pre-existing AndroidManifest/gradlew modifications. libalib.so off = 209,564,160 B (verified on disk); dev-dependency `tauri features=["test"]` exists in Cargo.toml as the doc says.
- Item 4: MC-9870/9871 inside 9870..9879. Closing keyword "Closes #1633" in handoff only (PR body not in diff). D6 answer is as the brief states; the doc/MC attribute it to the maintainer, matching the brief.

## Findings
1. EDITORIAL, known-limitation: the Conditions line says "31.6-32.0 C". The run logs show readings up to 32.7 C (round 10 after; before-readings up to 32.6, i.e. 1.0 C above t0 31.6, the gate limit). Correct to "31.6-32.7 C". Does not affect the conclusions.
2. EDITORIAL, known-limitation: the `on` libalib.so size (82,830,384) is not in any raw file kept (cargo target dir now holds the off build; only the off size 209,564,160 reproduced). The +126.7 MB figure is consistent with the APK delta (126.73 MB) so it is plausible; either label it INFERENCE or cite the source.
3. EDITORIAL: Findings doc says the desktop target resolution was not checked; handoff says the same. Honest limitation, no action. CI `rust-check.yml` exists and covers the Cargo.toml edit on the PR path (not Rust-skipped), so the claim "CI does not build Rust on the PR path" in the handoff may be inaccurate; verify against rust-check.yml triggers before restating.

## Limitations
No rebuild or device access. `cargo tree` claims not re-run. MC-9728/MC-9770 referenced by the doc exist in PLAN/mc files (grep hits in stages/1619 and mc/1619-t0b).
