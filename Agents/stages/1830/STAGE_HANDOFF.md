# #1830 stage handoff: 0.1.1 version single-sourcing, release-check hardening, tracked Cargo.lock

Single-stage ticket (Tier 2, build pipeline). Base `e2d7d803e`, branch `claude/1830`, one PR (`Closes #1830`).

## What landed
- Version 0.1.1 in `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `appVer` (`src/ts/storage/database.svelte.ts`) and `version.json` (`0.1.1-up2026.10.295`). Android versionCode is derived as 1001, above the installed MVP's 1000 (MC-10716). `appSubVer` stays `up2026.10.295`: the last merged upstream (`7be086964`) and upstream's newest commit (`b50f29ab6`) both carry 2026.10.295 (MC-10774).
- `src-tauri/Cargo.lock` is tracked, as a fresh `cargo generate-lockfile` (MC-10718, MC-10772). The root `.gitignore` no longer ignores it.
- `util/checkVersionAgreement.mjs` runs in CI's required `check` job, before the install. It takes the strict-majority value of the voters among package.json, tauri.conf.json, Cargo.toml `[package]`, the lock's `risuai` entry, `appVer` and the version.json base, and names each source that differs. It also checks that the version.json suffix equals `appSubVer`, and that the conf and `appVer` are plain MAJOR.MINOR.PATCH within the update contract's versionCode bounds.
- `rust-check.yml` runs `cargo check` and both `cargo test` steps with `--locked`. A weekly, report-only drift probe (`cargo update --dry-run`) writes to the run summary (MC-10773).
- New non-required `.github/workflows/bundle-smoke.yml` builds a Linux deb with `tauri.test-build.conf.json` (MC-10770).
- Tests: reproducers R1 (versionCode > 1000), R2 (lock tracked and not ignored), W1 (CI step), W2 (`--locked` and drift probe), all shown red on base. Agreement-script rows A1-A11 and the bundle-smoke structure row S1t. Compatibility guards G1/G2 (`.rtb` manifest writer and vector head `w` at '0.1.0' and '0.1.1') and G3/G5 (lock parity with the npm Tauri packages; jni and the updater present).

## Gates
- Sizing: investigator. Plan: designer (Sonnet), v1 to v3. Grilling: an independent adversarial-reviewer; four questions asked (MC-10770..10773).
- Gate 1: r1 `[REJECT]` (no reference source for the agreement rule; fixed with a strict-majority rule), then r2 `[EDITORIAL]` (three amendments, all met).
- Gate 2: r1 opus-reviewer, changed contracts save-format and release identity. Verdict `[REJECT]` on one test defect: the suffix was hard-coded in `checkVersionAgreement.test.ts`. The remediation was re-checked by a fresh Sonnet adversarial-reviewer: `[APPROVE]`.
- No senior-advisor: the lock and the script are cheap to revert, and the irreversible part (versionCode 1001) is the maintainer's ruling.
- Reports are under `%TEMP%\risu-b715\1830\`: inv1, plan-v1..v3, grill1, gate1r1, gate1r2, impl1, gate2r1, remed1, gate2r2.

## Decisions
MC-10770..10774 in `Agents/mc/1830.md`. MC-10716..10718 are lane A's entries; they are not in the repository yet.

## Contract findings
- No reader branches on the `.rtb` manifest `writer` (`parseManifest` requires only an object) or the vector head `w` (`classifyHead` coerces it). Files written by 0.1.0 and by 0.1.1 both read.
- `.bin` is unaffected.
- User-visible effects of the bump: `{{version}}` returns 0.1.1, `{{majorversion}}` stays 0, and the Realm `x-risuai-info` header sends `0.1.1;<platform>`.

## Leftovers
- `cargo audit` on the fresh lock found 6 vulnerabilities, all in `zip` 4.6.1, reached only through `tauri-plugin-updater` 2.13.3 (`~2.13.1`). Six warnings were also reported (unmaintained or unsound crates). The fix needs an updater outside `~2.13`; it becomes a follow-up issue before the desktop updater is switched on.
- `.github/workflows/android-release-apk.yml` still carries two comments that say the lock is untracked. The file is SHA-pinned by W7 in `util/androidReleaseWorkflow.test.ts` (a signing-contract change), so they wait for the next signing-reviewed edit of that file.
- Release builds do not pass `--locked`. Making them do so is a follow-up that changes the pinned release-workflow tests.
- After merge, a pull silently replaces any local ignored `src-tauri/Cargo.lock`, because git updates ignored files by default. The main checkout's and Risu-Build's old locks were copied to `%TEMP%\risu-b715\1830\lock-backups\` before merge.

## Next
Nothing staged after this ticket. Proof builds (MC-10771) run on `claude/1830` after the push: `desktop-test-build.yml` with six targets and `android-build.yml` debug aarch64. Their results go in the PR.
