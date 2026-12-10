# Stage handoff: #1696 binary WebMessage stage path, spike and design

## Completed

- Branch `claude/1696`, commits 484b5d929 (dark stage path) and f3887bc14 (marker fix), plus the records commit. The PR says "Refs #1696": the issue stays open because the D3 go/no-go is the maintainer's.
- Tier 2, critical contract (persisted write path). Plan r4 passed Gate 1; Gate 2 (fresh opus-reviewer) APPROVE; the f3887bc14 re-check APPROVE.
- Device rows ran on Note 9 phone 1 in one lease. The results are in `Agents/Findings-2026-12-11-1696-binary-stage.md`.

## Architectural decisions

- The path ships dark (MC-10151). The Rust stage, the JNI exports and the measure commands sit under Cargo feature `measure` (jni =0.21.1 optional, MC-10152), and the page bench under `MEASURE`. The release APK carries only an inert Kotlin ArrayBuffer branch, which drops every frame when the native export is absent (MC-10150; N1 confirmed on device).
- The stage is a bounded memory store keyed by write id: 8 MiB a frame, 2 pending per id, 8 entries, 32 MiB, 60 s. The commit stays a Tauri invoke that checks the staged length and delegates to the unchanged `write_chunk_key_with` (MC-9761: no new loss window). Staging is dropped on reload, abort and the boot sweep.
- Release-absence markers must be strings the binary holds (MC-10158).
- Safety and D3 reading rules: MC-10153 to MC-10157, MC-10159.

## Changed files

- `src-tauri/Cargo.toml`, `src-tauri/src/{lib.rs,native_measure.rs,chunk_stage.rs,chunk_stage_vectors.json}`
- Android (generated project): `HostMessageListener.kt`, `NativeStreams.kt`, `StageBridge.kt`, `StageBridgeTest.kt`
- `src/ts/android/{stageFrame.ts,stageFrame.test.ts,stageBench.ts,stageBench.test.ts}`, `src/ts/bootstrap.ts`
- `util/checkReleaseDist.mjs`, `Agents/Tools/device/release-absence.mjs`
- Records: `Agents/mc/1696.md` (MC-10150 to MC-10159), the findings file, this file

## Test results

- Rust: 948 tests default, 985 with `--features measure`. Vitest: 179 in the new files. Kotlin: 13 (StageBridgeTest).
- Pre-push: the source-scan set passed (203 files, 6854 passed, 3 skipped); svelte-check reported 0 errors with an 8 GB heap.
- Device: every binding safety row passed at its count, and so did the controls. Depth 2 runs at 5.74x (page-cache-bound) and 4.65x (durable) the best base64 rate; depth 1 at 2.6x. The hold passes at 4 MiB; at 8 MiB one frame took 61 ms. The binary arm's peak memory is lower than base64's. Details are in the findings file.

## Unresolved

- D3 go/no-go: the maintainer's.
- The 8 MiB hold is not a pass, and depth 2 at 4 MiB frames (rate and hold) was not measured. If production frames would be 4 MiB, that arm is the missing number.
- The R-S2 non-last commit window cannot be hit by `am force-stop` (MC-10159). It stays diagnostic and incomplete.
- Gate 2 editorial items, known limitations: E1 no test pins the depth-2 `flushed` AND; E2 no test pins abort ordering against an in-flight commit; E3 a missing blank line in lib.rs; E4 the module doc says entries drop "after MAX_AGE", but eviction happens only on the next put.
- The gfx script's `maxFrameMs` parses only the printed framestats rows. The findings use the histogram. The script lives in local scratch, not in the repository.

## Next stage instructions

- If the maintainer says go: a production ticket replaces the dark bench with a real writer. That writer streams page-born bytes as depth-2 frames, with the frame size chosen against the hold bar (measure 4 MiB depth 2 first). It enables the stage in release builds under a new decision, because MC-10151 keeps it dark until then, and keeps the commit-as-invoke contract (MC-9761). It needs its own Gate 1, critical contract, and the device rows of this spike re-run on the release-shaped build.
- If no-go: decide whether to remove the dark code or leave it for later measurements. Removing it touches the same files listed above.
- Raw device evidence stays in `%TEMP%\risu-b715\r1696\device\` on the maintainer's PC (scripts, run folders, APK hashes).
