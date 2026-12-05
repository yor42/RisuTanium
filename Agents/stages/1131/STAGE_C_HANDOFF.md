# #1131 stage C handoff: native `.bin` export, Android keep-alive

Date: 2026-12-05. Session: the #1131 stage C ticket session. Base: origin/main `30b45688e` (stage B merged as #1356). Branch `claude/1131-c`. PR: stage C (`Refs #1131`; the issue stays open for the Android default flip).

## Completed in this stage

- Rust (`src-tauri/src/native_export.rs`): the export `Slot` gains an atomic `writing` flag. It is set in `start_with` after the copy thread is spawned, while the slot lock is held. It is cleared in `run_export`'s terminal critical section after the terminal state is stored (so after `sync_all`, the size check, the fenced removal and the handle drops), and by a named drop guard that takes the slot lock if the thread unwinds. `active_bytes()` reads the job's output bytes while `writing`, otherwise -1, with two atomic loads and no lock.
- JNI (`lib.rs`): `Java_io_github_yor42_risutanium_NativeStreams_nativeExportActiveBytes` (android only, `catch_unwind` -> -1), beside `nativeImportCopiedBytes`.
- Kotlin: `NativeStreams.nativeExportActiveBytes()` + `OrNone`; pure `nativeJobBytes(import, export)` in `NativeImportKeepAlive.kt` (-1 when neither job runs, else the saturating sum of the non-negative counts); `KeepAliveService`'s single process policy reads it. The policy class is unchanged, so #1033 C's stop guard and partial wake lock now also cover a `writing` export. Comments and log texts in `KeepAliveService.kt`/`KeepAliveBridge.kt` are job-neutral. Wake-lock tag `risutanium:nativeImport` kept.
- No TS, no en.ts keys, no persisted format change; the Android route still runs only in measurement builds with the knob (MC-7911).

## Architectural decisions

MC-7960 in `Agents/mc/1131-c.md`. Plan: designer PLAN-C r2 (scratch); Gate 1 round 1 [REJECT] (C6 could hang under a lock-taking reader instead of failing), round 2 [EDITORIAL] (holder bound above every receive timeout; sampler stop flag), both applied.

## Test results

- `cargo test --lib native_export`: 73 passed (65 + C1-C8); `cargo test --lib native_import`: 52 passed (Windows host; re-run by the orchestrator and by Gate 2). C tests looped 15-20 times, all green, about 0.3 s each.
- `cargo check --lib --target aarch64-linux-android`: Finished (needs `CC_aarch64_linux_android` pointing to the NDK's `aarch64-linux-android24-clang.cmd`).
- Kotlin, outside PR CI: `gradlew :app:testUniversalDebugUnitTest --rerun-tasks` in a scratch copy of the main checkout's `src-tauri/gen/android` with the worktree's tracked files laid over it, JDK temurin-17.0.20: 556 tests, 0 failures; `NativeImportKeepAliveTest` 21 (15 + K1-K6).
- Vitest source-scan set (177 files): 5993 passed, 3 skipped. svelte-check: 0 errors (5 warnings already present).
- No unit regression reproducer: the defect (CPU suspend or service stop during a native write) is device behaviour, and every new test is a compatibility guard on new API. Falsification is by mutants (scratch only). Rust MR1-MR7b were all killed (`%TEMP%\risu-1131c\mut-results.txt`; MR1, the lock-taking reader, ends by bounds in about 10 s and does not hang); Gate 2 killed MX2 (an unnamed drop guard) and MX3 (set after the lock is released). Kotlin MK1-MK5 were all killed in Gate 2's re-run (`%TEMP%\risu-1131c\g2scratch\kmut2-results.txt`, base 21/21). The session's own first Kotlin mutant record (`kmut-results.txt`) is void: Gradle never ran there. MK4 is killed by K1 and K2 only. MK6 (the service omits the export) and MJ1 (JNI name) cannot be killed on the host; D1 covers them.
- Gate 2 (opus-reviewer): [EDITORIAL] (`%TEMP%\risu-1131c\gate2-r1.md`): F1 (cite the re-run Kotlin mutants) done here; F2 (MK4's real kill set) recorded; F3 (three comment lines longer than the file's usual wrap) left as is.

## Unresolved and leftovers

- Device rows owed (Note 9 only; Fold 7 never; Tab S9 only if asked; MEASURE build of merged C, knob `android`, synthetic data): N1-N7 from stage B (N6 `android,refuse-open`; N7 `android,reject-staging`; N5 not runnable on the current Note 9 picker), plus D1 (screen off right after `start` on a large export: `dumpsys power` lists the PARTIAL_WAKE_LOCK `risutanium:nativeImport` while `writing`, the export completes with equal size, and the lock is gone within about 15 s of `done`) and D2 (`location.reload()` over CDP during `writing`: KeepAliveService stays up through the reload, the follow card and end text appear, the service ends afterwards). Optional D0: D1's dumpsys check on a stage B build shows no lock (the pre-fix diagnostic).
- Known limitation (inherited from #1033 C): the lock is taken only by a poll (every 15 s, plus an immediate poll on a hide). An export that starts while the app is already hidden can be suspended by a screen-off before the next poll; the copy then waits for the next wake. This stalls the copy but does not corrupt it.
- Known limitation: a stalled write (a provider that blocks) releases the lock after 60 minutes without progress but keeps deferring page stops while the thread runs; the service stays until the write returns, a Stop tap, the dataSync timeout or process death. Same as import.
- L1 / follow-up O1: a panic in `run_export` after `copy_all` clears the flag but leaves the job `writing` until process death (pre-existing). The follow-up option: put the post-copy section under `catch_unwind`, end a panic as `failed`/`internal` with file `kept`, and spawn through `std::thread::Builder` with an error branch, as native_import does. It changes error behaviour, so it needs its own ticket and page check.
- Stage A E3/N2 (a rejected status poll leaves the page flag set until reload) and E4 (duplicated path helpers): still follow-up candidates; C reads the Rust flag, not the page flag.
- The `open` phase (the page's `take` calls) stays covered only by the page's `backupSave` busy entry.

## Instructions for the next stage

1. Device session: build a MEASURE APK of merged stage C, set the knob over CDP and run N1-N7 plus D1/D2 (D0 optional, on a stage B build) per `PLAN-r1.md`/`PLAN-r2.md`, `PLAN-B.md` and the rows above. Synthetic data only.
2. After the rows pass, a follow-up PR flips the Android default (removes the measurement gate, MC-7911).
3. Ask the maintainer before starting either (MC-3621, MC-3622).
