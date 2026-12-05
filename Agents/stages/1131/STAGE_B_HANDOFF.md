# #1131 stage B handoff: native `.bin` export, Android URI arm

Date: 2026-12-05. Session: the #1131 stage B ticket session. Base: origin/main `326f11d62` (stage A merged as `cc8ff11fc`). Branch `claude/1131-b`. PR: stage B (`Refs #1131`; the issue stays open for stage C and the Android default flip).

## Completed in this stage

- Plan amendment `PLAN-B.md` (r2) on top of `PLAN.md` r3. Gate 1 round 1 [REJECT] with four substantive gaps (`gate1/gate1-b-r1.md`), all adopted; round 2 [EDITORIAL], accepted (`gate1/gate1-b-r2.md`).
- Rust (`src-tauri/src/native_export.rs`, `lib.rs`): `native_export_open_uri` and its testable core `open_uri_with`: `export_append::check_target` with the app identifier, then `exportBusy`/`busy`, stale-`open` abort, staging, the plugin `wt` open under `catch_unwind` with the slot guard held, a regular-file check. The URI arm never removes; once its open ran, every failure or abort reports `kept` (MC-7910). Non-mobile builds refuse with `platform`.
- Page (`nativeExport.ts`, `backuplocal.ts`): `nativeExportOpenUri` (one reply parser with the path arm); the route opens the URI arm when the writer is the Android save dialog's `content://` document. Android eligibility only in measurement builds with localStorage `risu-measure-native-export` naming `android` (MC-7911); `refuse-open` and `reject-staging` knobs for rows N6 and N7. `util/checkReleaseDist.mjs` lists the knob key, so CI's dist check fails if it survives a release build.
- Keep-alive: no new code (as r2): the export runs under the `backupSave` busy entry, and the reload follow starts its own; a test checks the entry is live from open to close.
- No new en.ts keys; no persisted format change.

## Architectural decisions

MC-7910 (URI arm reports `kept` after its open) and MC-7911 (Android route gated on a measurement build and the knob until N1-N7 pass) in `Agents/mc/1131-b.md`. The fences: (a) unchanged code on the URI arm (JS route only after `released`); (b) moot; (c) `claimTouched` after a released fallback or a `kept` refusal, so the JS route's first `export_append_b64` truncates.

## Test results

- `cargo test --lib native_export`: 65 passed (Windows host). `cargo check --lib --target aarch64-linux-android`: passed (compiles the mobile branch of the command).
- T1-B (regression reproducer) red on the base page code on its call-log assertion, re-run by the orchestrator with the final fixture, then green.
- Vitest: the repo-wide source-scan set plus the stage tests, 181 files / 6149 passed / 3 skipped (before the Gate 2 fix); after the fix the 4 touched files pass (142 tests). svelte-check: 0 errors (5 warnings already present).
- Gate 2: [EDITORIAL] (`gate2/gate2-opus-r1.md`, E1-E4). E1 (claim a content document touched after a rejected open with an empty slot) and E2 (release-checker row) fixed; the fix re-check asked for two guard rows (`gate2-fix-r1.md`, [REJECT] on a test gap), added, then [APPROVE] (`gate2-fix-r2.md`). E3 (the fake answers `busy` where Rust answers `exportBusy`) and E4 (staging chunks pinned at 4 MiB) stay known limitations.
- Mutants (scratch only): Rust MB3, MB4, MB6, MB9, MB10 killed; page MB1, MB2 (three variants), MB5 (two), MB7, MB8, MT11 (Android, smaller chunk) killed. A larger `chunkBytes` is equivalent (the staging writer hands at most 4 MiB buffers).

## Unresolved and leftovers

- Device rows N1-N7 owed (Note 9 only; Fold 7 never; Tab S9 only if asked), on a MEASURE build with the knob `android` (N6 `android,refuse-open`; N7 `android,reject-staging`). N5 (second provider) is not runnable on the current Note 9 picker (M1 findings).
- After N1-N7 pass, a follow-up PR flips the Android default (removes the measurement gate) and drops the knob from the release markers only if the knob stays measurement-only.
- Stage A E3/N2 (a rejected status poll leaves the flag set until reload) and E4 (duplicated path helpers): not addressed; follow-up candidates.
- An `assets/**` key whose basename is `database.risudat`: the `.rtb` restore builds `assets/${name}` from the entry name after `creatableViolation`; whether that rule refuses the name is not traced. Both routes, not #1131; follow-up check.
- Android staging chunks are 4 MiB (`CHUNK_MAX` buffers), not the 8 MiB `WRITE_CHUNK_BYTES` ceiling.

## Instructions for the next stage

1. Device session: build a MEASURE APK of the merged stage B, set the knob over CDP, run N1-N7 per `PLAN-r1.md`/`PLAN-r2.md` and `PLAN-B.md`, synthetic data only.
2. Stage C (JNI `nativeExportActiveBytes()` and #1033 C's stop guard and wake-lock policy extended to `writing`): `open_uri` holds the export slot mutex while the plugin's mobile call runs, so the JNI reader must read atomics without the slot mutex, as `native_import::copied_bytes` does (Gate 1 F5).
3. Ask the maintainer before starting either (MC-3621, MC-3622).
