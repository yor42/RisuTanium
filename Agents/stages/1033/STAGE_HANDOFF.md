# #1033 stage handoff: stage C (Android keep-alive, wake lock, boot-stop guard)

Date: 2026-12-01. Base: origin/main `a9ab6352a` (stage D merged). Branch `claude/1033-c`. PR `Refs #1033` (the issue stays open; lane A decides closeout after the device rows). Stage D's desktop open-path code is untouched.

## Completed (C)
- `NativeImportKeepAlive.kt` (new, pure Kotlin, no android imports): `poll()` (partial lock taken on first sight of a copy and on every change of the byte count, released when nothing copies or after 60 min without progress; returns true when a deferred page stop must run), `pageStop(STOP|LINGER)` (defers while `copiedBytes() >= 0`, except a STOP inside 10 s of a delivered Stop tap, which is honoured and uses up the tap), `pageStarted()`, `stopTapDelivered()`, `serviceGone()`. Clock `SystemClock.elapsedRealtime()`.
- `KeepAliveService.kt`: process-wide policy; one `schedulePoll` chain (first poll 1 s after create, then 15 s; a hide polls at once); lock released in `onDestroy` and `onTimeout`; `endIfWanted` consults `pageStop(LINGER)` only after `display.endWanted()`; `stopTapDelivered` on DELIVERED or CONFIRMED. Wake lock tag `risutanium:nativeImport`, `setReferenceCounted(false)`.
- `KeepAliveBridge.kt`: `stop` (STOP) and the delayed stop (LINGER; covers `stopAfter`, `stopAfterWithOutcome`) are deferred while a copy runs; `start`/`startState` call `pageStarted()` after a successful launch. No page-side change: the reloaded page's boot stop is deferred and the reattach busy entry's start clears it.
- `NativeStreams.kt` + `lib.rs`: JNI `nativeImportCopiedBytes` (`Java_io_github_yor42_risutanium_NativeStreams_nativeImportCopiedBytes`, read-only, panic gives -1, `cfg(target_os = "android")`); `native_import.rs`: `copied_bytes` attribute is now `cfg_attr(not(any(android, test)), allow(dead_code))`. Manifest: `android.permission.WAKE_LOCK` (MC-6300).
- Gate 1 (opus-reviewer) [EDITORIAL] E1-E8 applied (early-end ordering, one poll chain, named clock, two extra assertions, delayed first poll, E8: stage D rebases on `lib.rs`/`native_import.rs`: already merged). Gate 2 (opus-reviewer) [EDITORIAL] F1-F4: F1 tests and F2 comment applied by the session; F3/F4 below.

## Tests and evidence
- Kotlin JVM: `NativeImportKeepAliveTest` 15 tests (guards of a new class; no regression reproducer qualifies at JVM level); whole `:app:testUniversalDebugUnitTest`: 537 tests at the coder's run (525 + 12), before the 3 session tests. Gradle ran in a scratch copy (`%TEMP%\risu-1033c\gradle`, JDK 17: the worktree lacks the generated `tauri.settings.gradle`).
- Rust: `cargo test --lib native_import` 35 passed; `cargo check --all-targets` clean of `copied_bytes` warnings; `cargo check --lib --target aarch64-linux-android` Finished.
- Mutants (scratch only, `%TEMP%\risu-1033c\mutants.cjs`): 24 of 26 killed first run; MK12b and MK18 (and Gate 2's MX1) survived and are killed by the three added tests (see table in the PR body).
- Not run by PR CI: ci.yml has no Gradle step, so neither the Kotlin tests nor the Android JNI compile run in CI; the local runs above and the device APK build are the only runs of the new Kotlin and the android `extern`.

## Known limitations
- E4: a Stop tap whose page hook sends no host `stop` leaves the tap honourable for 10 s; a stop in that window (a reload's boot stop, a legacy-mode frame) ends the service mid-copy. The reattach's start launches a new instance whose first poll takes the lock again.
- F3: in legacy bridge mode another frame's `stop` can set a deferral during the importing page's commit; before C that call ended the service at once.
- The wiring (poller, bridge guard, `pageStarted` placement, `onDestroy`/`onTimeout` release, early end, tap mark, JNI symbol at link time) has no JVM test; device rows carry it.
- Doze deep idle, other phones and OEM battery managers are not covered by run 13.

## Device rows owed (Note 9, synthetic; lane A queues; the session ran none)
- D4: hand pick of a native copy, USB unplugged (wireless adb or one replug sample after the gap window; adb-over-Wi-Fi may itself affect suspend), screen off 5 min. Pass: largest progress gap under 5 s (progress log read afterwards from logcat), `dumpsys power` during the copy lists a PARTIAL_WAKE_LOCK of uid/package `io.github.yor42.risutanium` (judge by uid and package: findings section 6 leaves the tag text unexplained), none within 15 s after `done`.
- D8: `location.reload()` mid-copy: no `KeepAliveService: Instance gone` between reload and the copy's end, `dumpsys activity services` lists the service throughout, it ends within 15 s plus the linger after the reattach card closes.
- D9: kill the process mid-copy (`am kill` after Home): `dumpsys power` shows no lock of the package; next launch passes D6's checks.
- D10: no import (a chat reply only): service runs, `dumpsys power` shows no lock of the package.

## Instructions for the next stage
None queued: the plan's stages A0, A, B, C, D are built. Remaining is device-row execution (D1-D10, R1) and lane A's closeout of #1033.

---

# #1033 stage handoff: stage D (desktop path arm)

Date: 2026-12-01. Base: origin/main `fd2288209`. Branch `claude/1033-d`. PR `Refs #1033` (the issue stays open for C, Android keep-alive and wake lock, which waits for MC-5415..5419 to be folded). Next stage: C.

## Completed (D)
- `src-tauri/src/native_import.rs`: `native_import_open_path` beside `open_with`: `PathFs` seam, `open_path_with`/`open_path_in`, `app_open_roots` (data and local data roots), unix `O_NOFOLLOW|O_NONBLOCK` open then `fcntl` clear, Windows plain read-only open (no lock). `lib.rs`: one handler line. Mobile refuses.
- Path constraints (I9): string rules (absolute, no NUL, 32 KiB, Windows Disk/UNC/Verbatim prefixes, no stream colons), `app.fs_scope().is_allowed` before any fs call of ours, `lstat` regular file and not a link, canonical path not under `app_data_dir` or `app_local_data_dir` (a missing root is skipped, any other error refuses), `in_scope` on the canonical path, after-open kind and `FileId` equality (unix dev/ino; Windows size and both times). No path in any error.
- Page: `NativeSource` `{kind:'path'}`; `loadBackupFromPicker` desktop dialog branch (cancel -> canceled, dialog error -> DOM picker, source closed in `finally`); `routePickedSource`; `OpenedRoute.picked`; `pickedSource` first-run marker; `.rtb` and Welcome first-run through the dialog. JS fallback and the OS-opened route unchanged.
- MC-6210..6213 in `Agents/mc/1033-d.md`.

## Gates
- Designer plan (Opus) `D-PLAN.md` (AI-authored input, kept outside the tree). Gate 1 (opus-reviewer): round 1 [REJECT] (F1 app-local-data deny-default gap; F2 `completeFirstSetup` widening broke T4-P11), revised; round 2 [EDITORIAL]. Gate 2 (opus-reviewer): [EDITORIAL] (comment wording E1/E2 applied; E3-E5 optional, not applied).

## Tests and evidence
- Rust (Windows host, `--target-dir %TEMP%\risu-1033d\target`, tauri 2.12.1, plugin-fs 2.6.0, plugin-dialog 2.8.1 from the main checkout's lock): `cargo test --lib native_import` 51 passed; full `cargo test --lib` 588 passed, 0 failed, 3 ignored (stage A baseline 572); `cargo check --lib --target aarch64-linux-android` finished (compiles the unix arm; it runs on no host, MC-5486). CI compiles no Rust.
- TS: `src/ts/drive` 226 files, 4768 passed, 1 skipped; scan set (areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry, nativeImport*, backuplocal*, hostBridge*, nativeReplyCommands, storeImportOpenedSource, openedRestoreCard, backupRouter*, restoreOpenedBackup, checkReleaseDist) 46 files, 1274 passed; svelte-check 0 errors.
- Reproducer TD1 fails on the base (`open` never called and asset bytes cross `put_assets_batch`); other new tests are guards. Mutants in scratch: 13 TS (MT1..MT12 and the opened-clause predicate) and MW1..MW12 killed after BASE PASS; MW12b (command passes only the data root) survived the first run, fixed by `app_open_roots` plus an IPC test, then killed.

## Known limitations
- The `cfg(unix)` arm runs on no host (MC-5486). Windows identity is metadata (weaker on FAT/exFAT); a local actor with write access to the picked folder can plant identical metadata; loopback-UNC spelling of an app root may not match the compare; on Linux the dialog may return cancel when no backend exists, so the DOM fallback does not trigger. Advisory not adopted: a Rust-owned dialog with a one-shot token (MC-6212).

## PC rows owed (Windows Tauri build, synthetic profile, CDP only; lane A schedules)
P1 native mark, commit, sha256 of named assets; `.rtb` and Welcome first-run through the dialog (record the route that ran, and whether `app_data_dir` existed). P3 reload mid-copy: card, outcome `done`, re-pick counts `present`. P4 (diagnostic) wall time of the JS fallback via the identity knob and a `.rtb` restore over plugin-fs against the DOM `File` route and native. P5 kill own PID mid-copy: no `assets/` temps, profile intact. P6 (diagnostic, security) CDP invoke of `native_import_open_path` on an unpicked scratch file gives `not in scope`; after a dialog pick (restore cancelled) a job, closed at once; an app-data or local-data path refused even after a pick. No device row: no Kotlin.

## Instructions for the next stage
C: unchanged from the stage B handoff (item 1); do not start before MC-5415..5419 are folded and the maintainer is asked.

---

# #1033 stage handoff: stage B (Android page wiring, capture, reattach)

Date: 2026-11-30. Base: origin/main `e66d7bdb0` (stage A merged). Branch `claude/1033-b`. PR `Refs #1033` (the issue stays open for C and D). Next stage: C (Android keep-alive, wake lock), then D (desktop).

## Completed (B)
- `src/ts/drive/nativeImport.ts` (new): invoke wrappers for the 7 stage A commands, the pre-copy driver (`openNativeImport`: open, size and 8 sample windows against the page's `File`, paged listing, `crossCheckPage` against the page index, marker name), `planNativeImport` (the shared planner with `withGroups`, names through `decodeEntryName`, every planned key noted written-this-page), `runNativeCopy` (500 ms status polls to a terminal state, invalid list paged, close must answer `closed` or the import fails), boot reattach (`nativeImportAtBoot`/follow), the page job flag, the MEASURE-only knobs `risu-measure-native-workers` (1..4, default 1, MC-5610) and `risu-measure-native-identity`.
- `backuplocal.ts`: native branch before the point of no return (open and identity, held listing, judge built before `lockCancel` and only with a piece source, plan); `assetDeletionSettled` and `writeMayHaveBegun` moved above the route split; the JS asset pass re-indented inside `if (nativePlanned === null)` (`git diff -w` is the review view); outcome mapping (`changed`/`sourceRead` -> `backupFileChangedWhileReading` and refused; `failed` -> throw -> `backupRestoreFailed`; `busy` never falls back); inlays and commit only after the close; `finally` closes a pre-copy job.
- `backupRouter.ts`: Load Backup arms the capture (128-bit token) and clicks the input in the same turn, never awaiting the arm; takes the URI with the same token after `change` (2 s bound, null -> JS route).
- `hostBridge.ts`: `importPickArm`/`importPickTake` over the channel and the legacy object. `maintenance.ts`: the asset sweep's live `shouldStop` reads the job flag. `bootstrap.ts`: reattach runs before store2 maintenance. `restoreProgress.ts`: reattach card. `en.ts` + 7 locales: `nativeImportReattachTitle`, `nativeImportReattachDone`. `util/checkReleaseDist.mjs`: both knob keys in `MEASURE_MARKERS`.
- Kotlin: `ImportPickCapture.kt` (pure policy: GET_CONTENT only; bind in [arm - 2 s, arm + 10 s] (MC-5740), one binding per arm; request-code pairing; `data.data` or one clip item; take once with the token; new arm and new page clear), `ImportPickBridge.kt` (legacy host object), hooks in `MainActivity.kt` (launch override, result after `checkedActivityResult`, `newPage` beside `AppUpdateService.shared.newPage()`), `BridgeScope.kt`/`HostMessageListener.kt` (`importPick` commands), proguard rule.
- MC-5740 in `Agents/mc/1033-b.md`.

## Gates
- Designer build plan (Opus) from plan r3: `Agents/stages/1033/b/B-PLAN.md` (AI-authored input).
- Gate 1 (opus-reviewer): round 1 [EDITORIAL], F1-F8 applied in the coder brief (close answer enforced, settle before copy, release-dist markers, legacy wording, take bound, reattach noJob rule, F8 PR-body line). F4 led to MC-5740.
- Gate 2 (opus-reviewer): round 1 [REJECT] (S1: native inlay restore and failed outcomes unguarded; reviewer mutants G1, G5, G7 survived), remediated with tests and E1-E4 wording; round 2 [EDITORIAL] (N1 comment placement, N2 doc wording: applied by the session). Reports, the build plan and the mutant table are in `Agents/stages/1033/b/`.

## Tests and evidence
- Step 0 guard set on the unmodified base: 19 files, 380 passed; after: all pass except localeParity before the translator (then 7/7).
- Regression reproducers T1a, T1b, T1c (channel), T1c (legacy): fail on the base with the new test and fake copied into a scratch base (no `native_import_open_uri`, asset bytes through the page batch command, no arm before the click); pass after.
- Guards: `nativeImportRoute.svelte.test.ts`, `nativeImport.test.ts`, `sweepNativeJobStop.test.ts`, `bootstrap.nativeReattachOrder.svelte.test.ts`, `hostBridge.test.ts` (TH1), Kotlin `ImportPickCaptureTest` and `BridgeScopeTest` (KB1): Kotlin 525 tests, 0 failures. svelte-check: 0 errors.
- Mutants (scratch only, session runner `%TEMP%\risu-1033b\mutants.cjs`): all 18 TS mutants killed (M23a/b, M24, M25, M27, M28, M29, M30, MR1, M31, MA1a/b, MC1, MC2, MC3, MD1, MJ1, M33); all 7 Kotlin mutants killed as test failures (M40a/b, M42, M43, M44, M45a/b). Reviewer mutants after remediation: G1, G2, G3, G5, G6, G7, G10, G11 and G4b (re-targeted) killed; G8, G9, G12 survive (accepted).
- No Rust change. The stage A Rust tests are unaffected.

## Known limitations
- Legacy bridge mode: any frame can steal the arm and read the captured URI string (not the bytes), as `OpenedFilesBridge.take()` already exposes opened URIs; LISTENER mode is main-frame-only.
- A status-call failure during the copy ends the page `failed` while Rust keeps copying; a later JS-route restore on the same page is not refused (needs an IPC failure; asset keys are content-named). Gate 2 E6.
- The busy text after a native `busy` says a reload ends all work; for a native copy a reload reattaches (Gate 1 F8).
- An inlay part shorter than its index entry on the native route (G12) has no test of its own; the page's size and listing cross-checks refuse such a file earlier.
- T18 checks `shouldStop` through `runManualCleanUp` with a recording sweep, not the full `sweepRunFullChain` path (Gate 2 E5).
- Interim before C: a reloaded page's boot stop may stop the keep-alive service mid-copy; the reattach busy entry starts it again.

## Device rows owed (Note 9, synthetic; lane A queues the run)
- D1: hand pick in Load Backup in LISTENER mode (the default; the arm path SP1 did not measure): phase note `native route: copy started`, commit, `adb pull` sha256 of `assets/` against the vectors. D1L (optional): the same with the debug force-legacy extra.
- D2: opened route from the Files app: native mark, commit.
- D3 (diagnostic): stage A's measurement plan (section below, steps 1-5) on a `VITE_RISU_MEASURE=1` build with `risu-measure-native-workers` = 1, 2, 4 set over CDP; also page heap at the end of planning.
- D5: `location.reload()` mid-copy: reattach card, outcome `done`, a re-pick counts `present`.
- D6: kill mid-copy; next launch: no `risu-write-*.tmp`, previous profile intact.
- D7 (diagnostic): `risu-measure-native-identity` = `mismatch` on the MEASURE build: note `sample mismatch`, JS route result, nothing new shown.
- R1 (standing release-check row for every later APK build session): a hand pick in Load Backup shows the native route mark (phase note `native route: copy started`); the APK recipe records the resolved wry version from the build's `src-tauri/Cargo.lock`.

## Instructions for the next stage
1. C: `copied_bytes()` (stage A) is the JNI source `nativeImportCopiedBytes`; the page's reattach busy entry and the boot-stop gap above are what C's stop guard closes. C must not merge before MC-5415..5419 are folded.
2. D: desktop `native_import_open_path` beside `open_with`; `nativeImport.ts` takes a `{kind: 'path'}` source next to `contentUri`; the page logic is shared.
3. If D1 fails in LISTENER mode, S1 fails: record it and take the MC-5480 route back to the maintainer (MC-5740 already built the look-back).

---

# #1033 stage handoff: stage A (Rust engine, URI arm)

Date: 2026-11-30. Base: origin/main `0123ba5ff`. Branch `claude/1033-a`. PR `Refs #1033` (the issue stays open for B, C, D). Next stage: B (Android page wiring, capture, reattach), then C, then D.

## Completed (A)
- `src-tauri/src/native_import.rs` (new): pure core over two seams (`RangeSource` positioned reads plus `len()` as the fstat; `FileOps` for every write and the compare read), an injectable `Slot` with one process static (`slot()`), job states `opened -> listed -> planned -> copying -> done|changed|sourceRead|failed` (forward only), 7 commands: `native_import_open_uri`, `_sample`, `_list`, `_plan`, `_copy`, `_status`, `_close`. No path command (stage D).
- `asset_batch.rs`: `write_one_streamed` beside `write_one` (temp `risu-write-<16hex>.tmp`, `create_new`, pieces of at most 1 MiB, sync, `rename_with_retry`; one-piece entries use `create_synced`); `prepare_put`, `DirState`, `lock`, `route_key` made `pub(crate)`.
- `durable_write.rs`: one defaulted `FileOps::open_read` for the held compare (MC-5611).
- `app_fs.rs` and `lib.rs`: `StartupSweep::take_or_walk_holding`; the sweep command leaves `assets` out of a fresh walk while the slot holds any job (MC-5614). `bootstrap.ts`: one comment sentence.
- `copied_bytes()` (bytes copied, or -1 when nothing is copying; no I/O) is ready for the stage C JNI and is `allow(dead_code)` until then.
- MC-5610..5614 in `Agents/mc/1033-a.md` (block 5610..5619).

## Command surface for stage B (MC-5612)
- `open_uri(uri) -> {job, size}`: `export_append::check_target(uri, identifier)` before any open, then a read-only plugin-fs `FilePath::Url` open on a blocking worker. Job token: 16-hex string.
- `sample(job, offsets[<=8]) -> [base64 window of <=4096 bytes]`.
- `list(job, cursor) -> {entries:[{ordinal, offset, nameLength, dataLength, name (base64 raw bytes)}], status: next|end|truncated, cursor}`; cursor must equal the previous page's `cursor` (0 first). Pages: at most 4096 entries and 1 MiB of names. A name over 64 KiB: `overBound`.
- `plan(job, [{ordinal, key, compare, group}]) -> {accepted}`, in pages; needs a listing that ended whole; ordinals strictly ascending and listed; key at most 4096 bytes; `group` unchecked.
- `copy(job, workers?) -> {started: true}`; workers clamped 1..=4, default 1 (MC-5610).
- `status(job?, invalidFrom?) -> {job, state, size, listed, planned, counts{written, present, invalid}, bytes, current, invalid[{ordinal, reason}], invalidNext, flushFailed, failure}`; no job argument reports the slot (`state: "none"` when empty). The invalid list is in processing order; merge by ordinal.
- `close(job)`: refused `busy` while copying.
- Refusals: `busy`, `noJob`, `overBound`, `badState`, `badCursor`, `badOrdinal`, `badKey`, `open-failed`, `sourceRead`, `refused-target: ...`.

## Gate 1 round 3 editorials absorbed
- 2: T5 probes the temp dir per multi-member group with that group's own member keys (write the first member, stat the others).
- 3: TG1's workers run uses a rename hook that delays the lower-ordinal member of each fold pair, so split routing fails every run (MG2 and MG3 kill it).
- 4: the compare read is `FileOps::open_read`; TG1's second run preloads first members with `compare` true, so the compare branch runs through the fake.
- 7: known limitation, stated on `Shared::halt`: on a stopped import the set of already-renamed orphans can differ from the sequential one (other groups' entries already started on the workers branch; the native fstat every 256 entries); the outcome and message are the same and nothing is committed.

## Tests and evidence
- Host (Windows, rustc per toolchain, `--target-dir %TEMP%\risu-1033a\target`): `cargo test --lib native_import`: 35 passed. Compatibility guard T21: `asset_batch` 77, `durable_write` 24, `app_fs` 41, `fs_boundary` 52, `store2_gate` 29, `export_append` 20 passed; full `cargo test --lib`: 572 passed, 0 failed, 3 ignored.
- `cargo check --lib --target aarch64-linux-android`: Finished, no error (needs the NDK 30 llvm `bin` on PATH and `CC_aarch64_linux_android`/`AR_aarch64_linux_android` for `ring`'s build script; without them `ring` fails to find `aarch64-linux-android-clang`). The `cfg(unix)` `read_at` arm compiles there and runs on no host (MC-5486 class).
- All Rust tests are guards over a new module (they cannot run pre-fix); mutants show they bite. No regression reproducer in this stage.
- Mutants (scratch `%TEMP%\risu-1033a\mut`, runner `%TEMP%\risu-1033a\mutants.cjs`, results `%TEMP%\risu-1033a\mutants-result.md`): final run after remediation, BASE PASS (35 passed): KILLED M1, M12, M14, M3, M5, M6a/b (compare always/never), M7a/b (sync dropped, multi and single piece), M8, M9, M10, M16a/b (done before the final flush / before the closing fstat), M11, M13 (covers M17), MX1, M15a/b, MB1, M18a/b, MU1, MS1, MF2a..e (reserve not charged, reason cap removed, no interning, over-long reason kept, clear keeps capacity), MG1, MG2 (TG2 and TG1), MG3 (worker loop bypasses group_queues; TG1). None survived. An earlier run had a stale BASE (a reset copy kept an old mtime, so cargo reused the M1 build); only BASE-PASS rows are reported. M4 not run (equivalent, plan).
- Not tested on host: the Tauri command wrappers (need an app handle; stage B's TS mocks and D1 cover the call path), the lib.rs sweep wiring expression (TS1 drives `take_or_walk_holding` with the same flag).

## Worker count and the device measurement plan (for B/C)
Default 1 (MC-5610). SP2 put the sequential native copy (17.3 MB/s, about 5.3 ms per file, n=5 loops) next to the JS import (18.3 MB/s, n=1); the per-file cost (temp, `sync_all`, rename) dominated. Workers are kept only if a device row shows they help. Plan for stage B's D3 row (Note 9, synthetic, adb allowed by the device rules of that stage):
1. Fixture: the spike fixture (`Agents/Tools/save-gen/synth-bin-gen.mjs --scale spike`, seed 1337: 17,076 entries, 1.456 GiB), on the downloads provider, Wi-Fi off, screen on, USB attached (note it), battery level noted.
2. Build: stage B's APK with a debug-only knob (phase log or CDP global) that sets the `workers` argument of `native_import_copy`; no person-facing setting.
3. Arms: workers 1, 2, 4; n=3 each, interleaved (1, 4, 2, 4, 2, 1, 2, 1, 4); between runs the app's `assets/` is reset by the stage's reset helper (or `pm clear` on the Note 9 playground), so every run writes all entries (no `present`).
4. Record per run: copy phase ms (from `native_import_copy` to the terminal status poll), ms per file, MB/s, `bytes` against time from the 500 ms polls (stalls), peak RSS (`dumpsys meminfo` at mid-copy), device temperature if available; one extra screen-off run at the chosen count for stage C (D4).
5. Decision rule: change the page constant from 1 only if the median copy time at N improves by at least 15 % over workers 1 and the per-run ranges do not overlap; otherwise keep 1. Any change ships in its own small PR with the numbers.

## Unresolved and leftovers
- INCIDENT (process): the coder ran its own MG1/MG2/MS1 mutant check by editing the worktree file in place and restoring it from a copy, against the scratch-only rule. The worktree file matches the reviewed state (session `cargo test` after the hand-back: 34 passed; Gate 2 read the diff); the session's own mutants ran in scratch only.
- Gate 2: round 1 [REJECT] (F1 T10 temp-name check was a tautology, M10 survived; F2 the bound did not account the invalid list), remediated; round 2 [EDITORIAL] (R2-1 T13 literal, R2-2 over-long reason case, R2-3 clear frees capacity: applied by the session and killed by MF2a, MF2d, MF2e; R2-4 accounted bytes are a model, not RSS: D3 records RSS; R2-5 mutant label fixed). Reports kept outside the tree: %TEMP%isu-1033agate2-report.md, gate2r2-report.md (copies in `Agents/stages/1033/gate2/`, with the final mutant table `mutants-final.md` plus the MF2 rows above).
- Known limitations: the lib.rs sweep wiring (`slot_holds_job()`) has no host test (F5; TS1 drives `take_or_walk_holding` with the same flag); vectors sha256 not checked in Rust (no sha2 dependency; T5/TG1 cut bodies with a test-local frame parser); the accounted bytes model the job, not RSS (Vec slack, key allocations), so the 192 MiB constant is checked against D3 RSS.
- Stage B must build the held judge before `lockCancel`, decode names through `decodeEntryName` from the listing's raw bytes, and cross-check the listing against the page index (plan "Header listing and plan").

## Instructions for the next stage
1. B: wire `nativeImport.ts` against the command surface above; the page passes `workers` from one constant (1). Read this section, the plan's B rows (T1, T1c, T14..T20, TC1, TJ1, K1, D1..D7, R1) and the A0 section below.
2. C: `copied_bytes()` is the JNI source (`nativeImportCopiedBytes`).
3. D: add `native_import_open_path` beside `open_with` as a second opener; the core is source-agnostic.

---

# #1033 stage handoff: stage A0 (TypeScript only)

Date: 2026-11-30. Base: origin/main `9f740d463`. Branch `claude/1033-a0`. PR `Refs #1033` (the issue stays open for the build). Next stage: the Note 9 spike (never merges, MC-5489), then A.

## Completed (A0)
- `src/ts/drive/nativeImportPlan.ts` (new, pure): `classify`, `planAsset`, `route`; per-asset `{key, observed, compare, group}`; `group` is the dense fold-group id from `foldAssetKey`, only with `withGroups`.
- `src/ts/drive/backuplocal.ts`: the inline import loop routes through the planner (`classify` where it routed, `planAsset` where it noted and observed); outcomes unchanged.
- `src/ts/drive/binAssetHeld.ts`: read-only `listedSize(key)` on the judge.
- Vectors: `src/ts/drive/tests/binGoldens/native-copy/{vectors.bin, vectors.json, README.md}`, builder `src/ts/drive/tests/nativeCopyVectors.ts`, test `src/ts/drive/tests/nativeImportPlan.test.ts` (generator guard, T3, T4 x5).
- MC-5580, MC-5581 in `Agents/mc/1033-a0.md` (block 5580..5589).

## Decisions and deviations
- Vector producer part uses the exporter's header layout plus `encodeRisuSaveLegacy`, not a full `SaveLocalBackup` run (MC-5581). T3 proves the framing through the real importer. A later stage that wants a real-export part can add it beside the hand-placed section.
- Routing names are `decodeEntryName` output: the BOM vector entry's routing name is `bom.png` (the JS route drops a leading BOM). `vectors.json` carries `name` (file bytes) and `routingName`. Rust must decode the listing's raw name bytes the same way (the plan says so; this is the concrete case for T5/T7).
- The JS-route result for the leading-dot name is `invalidName` (store refuses); the case pair and NFC/NFD pair are stored separately on the in-memory file model.

## Tests and evidence
- `node node_modules/vitest/vitest.mjs run` on `src/ts/drive/tests/{backuplocal*,assetBatch*,binAssetHeld,binGoldens,rtbRestore*,backupRouter*,nativeImportPlan}`: 41 files, 975 tests passed (T21 compatibility; no existing test edited).
- T3 (compatibility guard) also passes with `origin/main`'s `backuplocal.ts` swapped in (before = after). T4 is a guard over a new module (cannot run pre-fix).
- Mutants in scratch `%TEMP%\risu-1033a0\scratch` (copy of `src`, junctioned `node_modules`), all KILLED: M20 (observe skipped, and a variant), M21, M22, M32, M34a (no NFC), M34b (no case fold), plus note-skipped, group-by-raw-key, `listedSize` on the wrong key. Script: `%TEMP%\risu-1033a0\mutants.cjs`.
- `svelte-check` (NODE_OPTIONS=--max-old-space-size=8192): 0 errors, 5 warnings (pre-existing; the load-config `ERR_INVALID_ARG_VALUE` line is printed by the tool before it completes).

## Gate 1 round 3 editorials 1-7
- Absorbed in A0: the vector side of 2 (the vectors hold a non-ASCII NFC/NFD pair and a Case/case pair, each with different bytes, so A's T5 can probe per group member). No other editorial touches TypeScript A0 code.
- Go to A (Rust): 2 (T5 probes with each group's own member keys: the vectors' non-ASCII pair `café`/`café` and the `Case`/`case` pair are in the vectors), 3 (TG1 workers-branch rename hook), 4 (FileOps has no read method: name the compare read), 7 (parity limitation text).
- Go to B: 5 (T1c: hold the arm reply pending, assert `click()` precedes its resolution; reverse on SP1-inverted (i)), 6 (S21/Security wording for the SP1-inverted (ii) look-back; fix the citation to the copy-time name line).
- Plan-text only (known limitation, no stage): 1 (risk 13 and I13: fold "no wider than `foldAssetKey`"; ß/ẞ may merge on APFS, unordered on the JS route as well).

## Instructions for the next stage
1. Spike (device): independent of A0 merging; A0's vectors are available to it.
2. A (Rust): read `vectors.json` through `CARGO_MANIFEST_DIR` (`src/ts/drive/tests/binGoldens/native-copy/`); `plan`/`planNoJudge` rows give the exact `{key, compare, group}` the page sends; `expected.stored` gives the bytes per key (hash by SHA-256) on a case-sensitive store. T5 must probe the host per group's own member keys.
3. B: the page's native plan calls `createNativeImportPlanner({judge, noteWritten, withGroups: true}).route(routingName, dataLength, tooLarge)` over the Rust listing's names through `decodeEntryName`; judge built before `lockCancel`.

---

# History: plan stage

## Plan stage (docs-only PR #1037)

(original heading: #1033 stage handoff: plan stage) (docs-only PR)

Date: 2026-11-30. Base: origin/main `6e4ca5df1`. Branch `claude/1033-slice1-plan`. Issue #1033 stays open for the build.

### Completed
- Plan r3: `Agents/stages/1033/PLAN.md` (designer, Opus; r0 -> r3).
- Gate 1: round 1 [REJECT] (5 substantive), round 2 [REJECT] (1 substantive; round 1 all closed), round 3 [EDITORIAL] (passed; 7 editorial findings, none blocking). Reports in `Agents/stages/1033/gate1/` (`gate1-report-1..3.md`).
- Senior-advisor challenge: AGREE WITH CHANGES (`gate1/advisor-1.md`); its plan corrections are applied in r2 (see the plan's "r2 changes" and "Finding dispositions").
- Sizing packet (AI-authored input, not an accepted report): `gate1/sizing.md`.
- Maintainer decisions: `Agents/mc/1033.md`, MC-5480..5489 plus one entry "MC-pending" (Q-R2-1, over-bound fallback shows nothing new) that needs an ID from lane A (block 5480..5489 is used up).

### Architectural decisions (summary; the plan is authoritative)
- Thin native task (MC-328 2): Rust holds the descriptor, lists headers from a cursor (cross-checked against the page index), copies the planned asset ranges into `assets/` through the existing key rules and temp+sync+rename write. The page keeps the container rules, routing (one pure `nativeImportPlan.ts` shared with the JS loop), the held judge, inlays and the commit. No Rust journal; no persisted progress record (MC-5482).
- Android URI: Kotlin capture of the WebView chooser result, paired with the launch, token-bound, cleared on a new page (MC-5480). Desktop: OS open dialog and a path arm (MC-5485..5487), all three desktop OSes (MC-5486), no sharing lock.
- Reload: the copy finishes, a card asks for a re-pick (MC-5481). Cancel stays refused after the point of no return (MC-5484). Wake lock only while Rust reports copying, non-reference-counted (MC-5483, D7).
- Stages: A0 (TS only) -> Spike (Note 9, never merges, MC-5489) -> A (Rust engine) -> B (Android wiring + reattach) -> C (Android keep-alive) -> D (desktop). See the plan's "Stages" table.

### Changed files (this PR)
`Agents/stages/1033/PLAN.md`, `Agents/stages/1033/STAGE_HANDOFF.md`, `Agents/stages/1033/gate1/*`, `Agents/mc/1033.md`. Docs only; CI skips `Agents/**`; nothing in `src` imports these.

### Tests
None run (plan stage). The plan's "Required tests" and "Mutants to kill" are the build's obligations.

### Unresolved, owed to the build
- Gate 1 round 3 editorial findings 1-7 (`gate1/gate1-report-3.md`): absorb in the stage that touches them (T5 non-ASCII probe, TG1 deterministic wiring, TG1 fake compare read, T1c kill condition for MA1, wording, two known limitations).
- D7 / MC-5415..5419 are not yet in the repository; PR C must not merge until lane A folds them.
- Release-check row R1 lives in PR B's device rows and in that stage's handoff.
- Third-party line citations come from an untracked `Cargo.lock`; re-check against the shipping build's lock (SP1 records wry/tauri versions).

### Next stage instructions
1. Lane A asks the maintainer to approve the plan.
2. First build session: stage A0 (TypeScript only, Sonnet coder per routing, Tier 2 Gate 2 by a fresh reviewer). The spike can be staged in parallel: device session, Note 9 only, adb touch on the picker allowed (MC-5489), synthetic data, branch never merges.
3. A waits for SP2's outcome, B for SP1's (plan "Spike" branches). Rust PRs carry host `cargo test` output and `cargo check --target aarch64-linux-android`.
