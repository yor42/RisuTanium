# #2303 B-2a stage handoff: native Android due store, trigger, boot re-arm and claims (implemented, dormant)

Stage: implementation of B-2a, one PR (`Closes #2303`; refs #2194 and #2150, which stay open). Branch `claude/b2a`, planned and implemented on origin/main `b288b2641`, then merged with origin/main `3cf4ab6fc` (B-1b #2302, #2331 fix); the head commit is in the PR.

## Completed
- Sizing `SIZING.md` (investigator); the scope came out about twice the estimate and the maintainer chose one PR with internal stages (MC-13600).
- Advisor challenge `ADVISOR.md` (senior-advisor); it surfaced the occurrence-identity question (MC-13604).
- Plan `PLAN.md` revision 3 (designer), with the Gate 1 round 2 editorials E1-E7 appended as binding.
- Gate 1, opus-reviewer, fresh each round: `g1-r1.md` [REJECT] F1-F3, `g1-r2.md` [EDITORIAL] E1-E7.
- Implementation in five Sonnet coder stages under Opus review (`impl1.md`..`impl5.md`, `impl1-result.md`; the Opus implement route was refused by the controller, MC-13605).
- Gate 2, opus-reviewer, fresh each round: `g2-r1.md` [REJECT] F1 (missing vitest halves of the caps and JSON vectors), F2 (parent fsync on install.json creation), F3 (detail codes visible in a notice; accepted limitation), F4 (FLAG_NO_CREATE on alarm cancel); remediation `fix1.md`; `g2-r2.md` [APPROVE].
- Maintainer rulings in `Agents/mc/b2a.md`: MC-13600 one PR staged, MC-13601 MY_PACKAGE_REPLACED re-arm, MC-13602 a legacy WebView (no WebMessageListener) disarms hidden runs, MC-13603 an unreadable or newer sched file is refused and kept, MC-13604 per-instant occurrence identity (B-1a parity), MC-13605 orchestrator record of the implement route. MC-13606..13609 are unused.
- DV-B2a-1 (Note 9 dormant row, release update-in-place and debug halves): PASS, see "Device row" below.

## Architectural decisions
- **Native files** under `noBackupFilesDir/sched/`: `install.json` (per-install incarnation), `due-v1.json`, `claims-v1.json`. Atomic write (temp, fsync, rename, directory fsync); unknown members kept at any depth; an unreadable or newer file is refused and kept (MC-13603); a resulting file over 8 MiB is refused as `too-large`. Only `due-v1.json` and `claims-v1.json` count for install-lost.
- **Codec**: `SchedJson.kt`, a pure-Kotlin JSON tree codec (JVM-testable, no org.json), with shared TS/Kotlin vectors under `src-tauri/gen/android/app/src/test/resources/sched/` and `src/ts/process/utility/schedules/tests/scheduleVectors.test.ts`.
- **Trigger**: JobScheduler job 23031 (`SchedJobService`), expedited on API 31+, a fallback job without an override deadline, build/schedule exceptions contained, an enqueue guard (schedule() on a running id stops it), and an inexact `setAndAllowWhileIdle` RTC_WAKEUP backstop alarm (`SchedAlarmReceiver`).
- **Re-arm**: shared `BootRearmReceiver` for BOOT_COMPLETED and MY_PACKAGE_REPLACED (MC-13601) with a `RearmRegistry`; R-3/#2192 adds its reminder re-arm there (reminder job ids 23100-23199).
- **Dormancy (B1)**: sync is refused while no RunSender is registered, so nothing is written, armed or scheduled until B-2b registers its sender.
- **Executor**: the noteAttempt send gate (F3 rules), a two-phase sweep with an injected `RecordVerdictResolver` (W2), per-instant occurrence identity (MC-13604).
- **Bridge**: `SchedBridge.kt` on the WebMessageListener channel (`BridgeScope.kt`, `HostMessageListener.kt`, `MainActivity.kt`); no legacy object (MC-13602). Every id request is answered; a Throwable answers `other`. TS side `src/ts/android/schedHost.ts`.
- **Restore**: `disarmSchedulesForRestore` (`scheduleRestoreClear.ts`) also clears the native store, fail-stop, with exactly one lazy `import()`.
- **Key envelope (MC-13542, brief ruling)**: the due copy carries the Keystore-wrapped key envelope; native unwraps at send time and fails closed on INVALIDATED/UNREADABLE; a key swap rewrites the entry first. The unwrap itself is B-2b's sender.
- androidx.work was not added (JobScheduler instead), so no approval item was needed.

## Tests
- JVM: `:app:testUniversalDebugUnitTest` with 13 new test classes (ApiLevel, Bridge, Claims, Containment, Due, Executor, Files, Gate, Json, Platform, Rearm, Sweep, Vectors) plus `BridgeScopeTest`.
- Vitest on the merged tree: `src/ts/android src/ts/process/utility/schedules src/ts/bootstrap`, 98 files / 1857 tests passed. `svelte-check`: 0 errors (9 pre-existing warnings).
- Mutants: coder and reviewer mutants in `impl*.md`, `g2-r1.md`, `g2-r2.md`; survivors and their dispositions are listed there.

## Known limitations (accepted)
- The `device-runs-*` detail codes are shown in parentheses in the user-facing `restoreSchedulesClearFailed` notice (g2-r1 F3).
- The afterClear check-then-cancel race is benign (g2-r1 F4, third bullet).
- F4 (FLAG_NO_CREATE on alarm cancel) has no unit test: PendingIntent has no seam.

## Device row
DV-B2a-1 PASS on Note 9 phone 1 (Android 9, synthetic data), `dv1-result.md` (device-runner; raw dumps in the run folder `%TEMP%\risu-b2a\dv1`). Release half: origin/main `b288b2641` release, updated in place to PR head `f7e0244c9` release (both signed with the persistent test key), then reboot, open, hide, reopen, hide. Debug half: the same with the debug builds, plus `run-as ... ls -la no_backup`. At every check (after update, after boot, after open/hide twice; both halves): no sched alarm (the only app alarm is the existing AppSync one), no job 23031 and no app jobs at all, no crash-buffer lines for the app, and no `no_backup/sched` (debug half). `BootRearmReceiver` lists BOOT_COMPLETED and MY_PACKAGE_REPLACED in `dumpsys package` and logcat shows its process start after each update, with no FATAL. `SchedJobService` (BIND_JOB_SERVICE) and `SchedAlarmReceiver` carry no intent filter, so `dumpsys package` does not list them; the session read them from the PR-head APK manifest with `aapt2 dump xmltree` (both present, `exported=false`). Pinned APK SHA-256: base release B408F25F..., head release A340FDC6..., base debug 3B6F17B9..., head debug C95FAADE....

## Leftovers for lane A
- B-2b (#2304): wire `pageScheduleOwner` to the native port (OI-3a); implement L8 from `Agents/stages/2302/STAGE_HANDOFF.md` (`nativeClaimPort` snapshot, settle with skipped/missed, recordOutcome switch-off rule, L2 ack) over `SchedClaims.kt`, which already carries skipped, missed and switch-off; the preparer must surface `too-large` (OI-4); OI-10/OI-11 notes (PLAN E3, E4); register the RunSender, which ends dormancy.
- Rust desktop incarnation deferred (OI-3b).
- MC-13542 is not filed in the repository (it lives in the brief); lane A files it.
- R-3/#2192: add one `RearmRegistry` call to `BootRearmReceiver`; reminder job ids are 23100-23199.
- The shared `node_modules` install is stale against the lockfile (vite 8.3.5 installed, `~8.3.7` wanted); not fixed here.

## Next stage instructions
B-2b (#2304) reads this file, `PLAN.md` (OI list and E1-E7), `Agents/mc/b2a.md`, and `Agents/stages/2302/STAGE_HANDOFF.md` L8. It starts only after the maintainer is asked (MC-3621, MC-3622).
