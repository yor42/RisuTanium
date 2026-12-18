# #2111 stage handoff: E3 kit (branch `claude/e3kit`)

Refs #2111 (no closing keyword: the maintainer owns E3 and closure). Base `origin/main` `6191c6ef5`.

## Completed

A MEASURE build (`VITE_RISU_MEASURE=1` plus Rust `--features measure`) now writes the `.rtb` restore copy's T1 per-stage timings and a device/app profile to two files in the app's external files dir, `Android/data/<package>/files/Documents/risu-e3/` (`restore-timing.jsonl`, `restore-profile.json`), pullable with `adb pull` without root (MC-12961). A Gradle property builds a side-by-side variant `io.github.yor42.risutanium.measure`, labelled "RisuTanium Measure", test key only, so the maintainer's Fold 7 release app and data are never touched (MC-12960). Release builds are unchanged: no recorder or command names in `dist`, no command in the library, same id, label, shortcuts and signing.

## Architectural decisions

- MC-12960, MC-12961 (maintainer), MC-12962 (orchestrator, inside them): Android-only registration, empty shortcuts overlay in the variant, no source kind or file name in the log.
- Recorder `src/ts/drive/rtbRestoreLog.ts` wraps the single choke point `copyRtbEntries`. A release build returns through an early `if (!MEASURE)` tail call. Every recorder entry, timer, listener and detached promise is total. Writes happen only from a 5 s timer and at stop, through one per-run invoke chain. Rows: `header`, `tick` (30 s), `native` (5 s), `series` (5,000 entries), `event`, `end`.
- Native `measure_restore_log_write` (`native_measure.rs`): compiled under `feature = "measure"` on every target, registered only on Android. Exact two-name allowlist, `document_dir()/risu-e3`, 1 MiB per call.
- Tools: `build-apk.ps1 -MeasurePackage` (only with `-Measure -MeasureFeature`; refuses an ambient or `-BuildEnv` property), `sign-install.ps1 -SignOnly` (test key, no device, `-Kind release` only).

## Files

See the PR diff. Plan: `E3-KIT-SIZING.md`, `E3-KIT-PLAN.md` (r2 plus the orchestrator amendments). Maintainer runbook: `E3-RUNBOOK.md`.

## Test results

Listed in the PR body: targeted vitest suites, the 24 existing restore suites, `svelte-check` 0 errors, `cargo test --features measure`, `cargo check` (no features; and `--features measure --target aarch64-linux-android`), Test-Runner measure cases, and the mutant tables.

## Unresolved

- No APK was built in this session (per the brief). The first native proof that mid-run flushes land is lane A's build check (S7) plus an optional Note 9 run (S8), or the maintainer's S9 pre-flight and E3 itself.
- Known limitations: N1 to N5 in the PR body.

## Next stage

1. Lane A builds and signs the variant per `E3-RUNBOOK.md` section 7, and checks `aapt dump badging` (package `...risutanium.measure`, label "RisuTanium Measure") and `release-absence --expect measure`. Optional: a plain release build shows `release-absence --expect release` and the unchanged id.
2. The maintainer runs `E3-RUNBOOK.md` sections 1 to 6 on the Fold 7 with the synthetic file `C:\Users\yor42\AppData\Local\Temp\risu-b715\e3kit\fixture\assets-50000-45568-136704-s1337.rtb` (4,567,097,742 B, sha256 `f96a2b79112a8e89a064bcafd69f73ff4b311c213c074a50d772bf9097b8aff0`).
3. Lane A reads the two files per section 8 and decides the next #2111 ticket (H1/H2, H3 or H7, `PLAN.md`).
