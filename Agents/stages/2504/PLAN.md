STATUS: PLAN READY

## Summary
- #2504 F2, revision 3 (after Gate 1 round 1 [REJECT] and the senior-advisor challenge). Native .rtb restore keep-alive: a third `nativeJobBytes` term, two JNI readers (`nativeRestoreCopiedBytes`, `nativeRestorePlannedBytes`) and the restore card from MC-14440..14444. While the native copy runs, the card's title is `Restoring backup: 42%` with a determinate bar, or `Restoring backup` with an indeterminate bar. It has no action, no chronometer and no avatar, and it wins over a reply card (MC-14444). The page card returns when the copy ends.
- The wake lock reuses the `NativeImportKeepAlive` policy unchanged. Only the restore job's counter feeds it (MC-14291).
- New in this revision:
  - A pure `NoticePostGate`: posting is allowed only from a successful `startForeground` up to the instance's first stop request. It guards the single notify site `repost()` and the 2 s restore chain (F1, N1).
  - The chain is armed from the built card through one pure delay function (N4), and the bar is a `NoticePlan` member (N5).
  - The strings ship in all 8 locale folders through the translator (MC-14446).
  - A JVM test cross-checks the `NativeStreams` native methods against the Rust `Java_` exports (N2a).
- 17 files; 3 `sonnet-coder` steps plus 1 translator step, all sequential.
- Nothing is user-visible until F3 starts a job. The release-build linkage and positive device observations are a blocking pending claim for F3's first device run (N2b-d).

## Requirements and scope
In scope (MC-14291, MC-14440..14444, MC-14446):
1. `nativeJobBytes(importBytes, exportBytes, restoreBytes)`: -1 when all three are negative, else the saturating sum of the non-negative terms (0 counts). Three explicit parameters with no default, so the service cannot silently omit the restore term.
2. JNI `Java_io_github_yor42_risutanium_NativeStreams_nativeRestoreCopiedBytes` / `..._nativeRestorePlannedBytes`: `catch_unwind` over `native_rtb_restore::copied_bytes` / `planned_bytes`, -1 on panic. Kotlin `external` declarations plus `nativeRestoreCopiedBytesOrNone()` / `nativeRestorePlannedBytesOrNone()`: `UnsatisfiedLinkError` gives -1, and the warning is logged once per process for the pair.
3. The lock chain is the existing policy fed the three-term sum. The lock tag is unchanged; comments name the restore job.
4. The restore card (MC-14440..14444), title-only layout (O1, judged a fair reading by Gate 1).
5. The no-post-after-stop invariant, now enforced by `NoticePostGate` at the one notify site. This is a shared-cause correction under MC-091; see D10.
6. Strings in `res/values` and the 7 locale folders (MC-14446). Android resolves them from the phone's language, not the app's language setting (MC-14446).
7. A JVM test of the JNI name parity, the JVM tests and the named mutants.

Out of scope:
- F3 (page route, `backupRouter`, supervision), F4 and F5.
- A "not progressing" card: MC-14445 is a scope cut, deferred to #2528 (related: #2522).
- Any change to tap honouring, `KeepAliveBridge.kt`, the TS consumer, the lock tag or the `NATIVE_IMPORT_*` names.
- The policy poll's own cadence and its behaviour between a stop request and `onDestroy` (see Risks).

## Approach and stages
All decisions are technical choices; no new MC entry is proposed.

- **D1. The term is plain and the policy unchanged.**
  - The counter adds per piece read and checked (native_rtb_restore.rs:955, :982), so a long single entry still shows as progress. The 1 h stall release applies unchanged (NativeImportKeepAlive.kt:64-82).
- **D2. MC-14442 deferral comes from the term.**
  - `pageStop` defers while `copiedBytes() >= 0` (NativeImportKeepAlive.kt:95-98). Tap honouring stays "as for a native import".
- **D3. The restore card is a whole plan.**
  - The title is the line, the text is empty, and there is no `bigText`, chronometer, large icon, target (a tap opens the app) or action.
  - The public version has the same title, no action and no bar; the title carries the percent.
  - It applies whatever the page mirror holds (v1, null notice, any v2 state), so a concurrent reply card and its Stop are hidden. That follows MC-14444 (product ruling): the reply stays stoppable in the app.
  - `buildNotification` reads the action only from the plan whenever a plan exists (KeepAliveService.kt:515), so the v1 `stopLabel` cannot show.
- **D4. An unknown percent gives an indeterminate bar.** `planned <= 0`, or planned -1 while copied >= 0, gives `Restoring backup` with an indeterminate bar.
  - This is transient. Planned bytes are added at plan time (:534) before `copying` is set (:1204). The progress counters are reset only in `open` (:477), which is refused while copying (:471), so no reset can race a running copy (F6).
- **D5. `restorePercent(copied, planned): Int?`, evaluated in this order (F4):**
  1. `copied < 0` or `planned <= 0` gives null.
  2. `copied >= planned` gives 100.
  3. `copied <= Long.MAX_VALUE / 100` gives `(copied * 100 / planned)`, which is exact floor and below 100.
  4. Otherwise `min(99, copied / (planned / 100))`, which is floor within one and capped at 99. Here `planned > copied > MAX/100`, so `planned / 100 >= 1` and the division cannot be by zero.
  - Floor, so the card never reads 100% while bytes remain unread.
  - The counter counts bytes read and checked before each piece is written (:440, :982), so 100% can show while the last pieces are written and synced. That is harmless and named (advisor insight 6).
- **D6. Restore chain, in the service's own idiom (N4).**
  - Pure functions:
    - `restoreLineRepostWanted(allowed, shown, now) = allowed && shown != now`
    - `restoreLineDelayMs(allowed, shown) = RESTORE_LINE_MS (2_000) when allowed && shown != null, else null`
  - Service:
    - `restoreLineCheck = Runnable { repostIfRestoreLineChanged(); syncRestoreTimer() }`.
    - `syncRestoreTimer()` is remove-then-post-if-delay, so there is one chain.
    - `syncRestoreTimer()` runs after every completed `repost()`, after a successful `startForegroundNow()` and at the end of every check. The chain is therefore pending exactly while the last built card shows a restore line and posting is allowed. A page update during a restore re-arms it at once.
  - First sight: `nativeImportPoll`, when `poll()` returned false, runs the check body once. The line therefore appears within 15 s even when no build happens. The immediate poll on hide (:321) and the first poll at 1 s also count.
  - The 15 s policy cadence is untouched.
  - Reposts happen only on a change of the shown line, so about 100 reposts per restore.
- **D7. Main-thread safety.**
  - Each JNI call does `SLOT.get_or_init` plus two SeqCst loads (native_rtb_restore.rs:442-458, :1243-1245), with no slot mutex and no I/O.
  - The two reads are not atomic together. The worst outcome is one tick of a plain line or a clamped percent; accepted.
- **D8. Rust attributes.** Drop `#[allow(dead_code)]` on the methods (:441, :451). The free functions (:1258, :1264) get `#[cfg_attr(not(target_os = "android"), allow(dead_code))]`, with chunk_stage.rs and durable_write.rs as precedent. The coder confirms with cargo that no new warning appears, adding the same `cfg_attr` to the methods if they warn.
- **D9.** The lock tag `risutanium:nativeImport` stays the same; device greps depend on it.
- **D10. `NoticePostGate` (F1, N1, advisor insight 2).**
  - The pure class in KeepAliveNotice.kt:

    ```kotlin
    class NoticePostGate {
      val allowed: Boolean          // false until foregroundStarted()
      fun foregroundStarted()       // opens only if no stop was requested
      fun stopRequested()           // closes for good (sticky for the instance)
    }
    ```

  - It is opened on the `true` return of `startForegroundNow()`, never inside `buildNotification`.
  - A private `markStopRequested()` calls `postGate.stopRequested()` and `mainHandler.removeCallbacks(restoreLineCheck)`. It runs in the same main-thread turn as each stop the service issues:
    1. the deferred-stop branch of `nativeImportPoll` (marks this instance; the companion also marks `live`);
    2. `onTimeout`, before `stopSelf()`;
    3. NO_PAGE in `deliverStopCommand`, before `stopSelf()`;
    4. the refused start in `startForegroundNow`, before `stopSelf()`;
    5. `endIfWanted`, only when `stopSelfResult(lastStartId)` returned true;
    6. the companion `stop()`, as `live?.markStopRequested()` after `stopService` returns.
  - `repost()` returns without notifying when `!postGate.allowed` and then calls `syncRestoreTimer()`, which clears the chain. Its one log line (`Post skipped: stop requested`) is written once per instance.
  - Why `repost()` and not just the chain: the same window exists for `countLineCheck`, `stoppingTimeout`, `applyNativePoll` and page updates (Gate 1 non-blocking note, advisor N1). One gate at the single notify site (:370-372) closes the whole class. MC-091 shared-cause record:
    - failure: a notify after the stop request posts an orphan ongoing card;
    - causal link: the same stop-to-`onDestroy` gap;
    - smallest correction: one gate in `repost()`.
  - Consequence: a `repost()` between `onCreate` and the first `startForeground` (for example `applyNativePoll`) no longer posts. `startForeground` builds from the current display right after, so nothing is lost.
  - Invariant: **no notify after a stop was requested, and none before the first successful `startForeground`.**
- **D11. Bar in `NoticePlan` (N5).**
  - Add `data class NoticeProgress(val max: Int, val value: Int, val indeterminate: Boolean)` and a last `NoticePlan` member `val progress: NoticeProgress? = null`.
  - `NoticePlan(` is constructed once, with named arguments (KeepAliveNotice.kt:609). No test constructs or destructures it (grep of the test tree), so no caller changes.
  - `buildNotification` applies `plan.progress?.let { setProgress(it.max, it.value, it.indeterminate) }`, the one source. `PublicPlan` is unchanged.
- **D12. Headers.**
  - KeepAliveNotice.kt:7-8: native holds no strings of its own, except the native restore line, whose two Android resources the service formats.
  - KeepAliveService.kt:31-33: add the D10 invariant.
  - KeepAliveService.kt:54-56: the restore line is not display state. `buildNotification` reads it from the restore job at every build, and its own check reposts when it changes. It is the one display change that does not go through `changeDisplay`.
- **D13. Log lines.**
  - `Restore line shown` and `Restore line ended` are logged when `shownRestore` changes between null and non-null in `buildNotification`, never per percent.
  - The `OrNone` warning is logged once per process: one private flag in `NativeStreams` for the restore pair, in the spirit of `stageAvailableOrFalse` (NativeStreams.kt:89-92). Every call still returns -1.

Stages. Each step is one dispatch, run in order, because steps 2 and 3 share KeepAliveService.kt and step 4 needs step 3's English file.
- **Step 1 (sonnet-coder, Rust).**
  - lib.rs: two exports after :832, copying the :822-832 shape (`#[cfg(target_os = "android")]`, `#[no_mangle]`, `catch_unwind(...).unwrap_or(-1)`) and its comment style.
  - native_rtb_restore.rs: the D8 attributes.
  - Verify (target dir under %TEMP%):
    - `cargo test --lib native_rtb_restore` (F1 baseline: 61 passed, 1 ignored)
    - `cargo check --lib`
    - `cargo check --all-targets`
    - `cargo check --lib --target aarch64-linux-android` (NDK env recipe, Agents/stages/1033/STAGE_HANDOFF.md:142)
- **Step 2 (sonnet-coder, term, externals, linkage test).**
  - NativeStreams.kt, after :48: two `@JvmStatic external fun`s, two `OrNone` wrappers with the once-per-process warning, and the comment "reads two atomics, takes no lock, does no I/O".
  - NativeImportKeepAlive.kt:3-6, :26-36, :42-44: the three-term saturating sum, and docs naming the restore.
  - KeepAliveService.kt:568-573: the third reader. Comments at :93-95, :559-560 and :589-590.
  - NativeImportKeepAliveTest.kt: three-argument calls at :264 and :269-276, then T1..T6.
  - New NativeStreamsLinkageTest.kt (T18).
  - Red first, in the scratch Gradle copy only: the stub `nativeJobBytes(a, b, r)` returns the old two-term result and ignores `r`. Record the T1..T6 failures, then implement.
- **Step 3 (sonnet-coder, card, gate, chain, English strings).**
  - KeepAliveNotice.kt: the D12 header, D11 types, and a new section appended after :627 (`RESTORE_LINE_MS`, `RESTORE_BAR_MAX = 100`, `RestoreLine(percent: Int?)`, `restorePercent`, `restoreLineOf`, `restoreNoticePlan(line, title, sdk)`, `shownNoticePlan(restore, restoreTitle, sdk, pagePlan)`, `restoreLineRepostWanted`, `restoreLineDelayMs`, `NoticePostGate`).
  - KeepAliveService.kt:
    - fields `shownRestore`, `postGate` and the once-per-instance skip flag near :62;
    - `restoreLineCheck`, `syncRestoreTimer`, `repostIfRestoreLineChanged`, `readRestoreLine` and `markStopRequested` near :82-111;
    - the poll branch (:96-106);
    - `onDestroy` removes the check (:147-160);
    - `startForegroundNow` opens the gate (:224-238);
    - the stop sites (:234, :256-258, :337, :376-378, :681-686);
    - `repost()` gated (:370-372);
    - `buildNotification` (:466-520): `shownNoticePlan(readRestoreLine(), ::restoreTitle, SDK_INT) { page plan as today }`, `shownRestore`, `setProgress`, D13 logs;
    - headers per D12.
  - `restoreTitle` uses `getString(R.string.keepalive_restore_percent, percent)` or `getString(R.string.keepalive_restore)`.
  - res/values/strings.xml: `keepalive_restore_percent` = `Restoring backup: %1$d%%` and `keepalive_restore` = `Restoring backup`, inserted before `</resources>`. Keep CRLF, no XML declaration and no final newline, as the file is now.
  - New NativeRestoreLineTest.kt (T7..T17). Red first in scratch against the stub base below.
- **Step 4 (translator, MC-058, MC-14446; ui-copy skill).** Write the two keys in the 7 locale files listed in Expected files.
  - Base each line on that locale's page key `keepAliveRestoring` without the ellipsis:
    - ko "백업 복원 중…" (ko.ts:5304); proposal `백업 복원 중: %1$d%%` / `백업 복원 중`
    - de "Backup wird wiederhergestellt…" (de.ts:5327)
    - es "Restaurando respaldo…" (es.ts:5309)
    - ja "バックアップを復元中…" (ja.ts:5444)
    - vi "Đang khôi phục bản sao lưu…" (vi.ts:5303)
    - zh-rCN "正在恢复备份…" (cn.ts:5304)
    - zh-rTW "正在還原備份…" (zh-Hant.ts:5349)
  - Rules:
    - `%1$d%%` stays intact and any `'` is escaped as `\'`.
    - CRLF in every file. ko has no XML declaration and no final newline. The other six keep `<?xml ...?>` and a final CRLF (byte check below).
    - The maintainer's edits are preserved.
  - The session checks parity afterwards: each of the 8 files holds both keys once.

Step 3 stub base (F3): one replacement of the new section that reproduces pre-feature behaviour, with all signatures present:
- `restorePercent` and `restoreLineOf` return null.
- `restoreNoticePlan` returns the app-name plan: title "", no action, `progress = null`.
- `shownNoticePlan` returns `pagePlan()` and ignores `restore`.
- `restoreLineRepostWanted` returns false and `restoreLineDelayMs` returns null.
- `NoticePostGate.allowed` is always true and both methods are no-ops (pre-feature: posts always allowed).
- The `NoticePlan.progress` member exists with its null default.

## Expected files
| File | Change | Pre-located range (base 92e3b4249) |
|---|---|---|
| src-tauri/src/lib.rs | +2 JNI exports | after :832 |
| src-tauri/src/native_rtb_restore.rs | 4 attribute lines | :441, :451, :1258, :1264 |
| .../risutanium/NativeStreams.kt | +2 externals, +2 wrappers, warn-once flag | after :48 |
| .../risutanium/NativeImportKeepAlive.kt | three-term sum, docs | :3-6, :26-36, :42-44 |
| .../risutanium/KeepAliveService.kt | reader, gate, chain, stop sites, build | :26-56, :62, :82-111, :147-160, :224-262, :329-342, :370-380, :466-520, :559-577, :589-590, :681-686 |
| .../risutanium/KeepAliveNotice.kt | header, `NoticeProgress`, `NoticePlan.progress`, new section | :3-16, :526-540, after :627 |
| .../res/values/strings.xml | +2 (CRLF, no decl, no final EOL) | before `</resources>` |
| .../res/values-ko/strings.xml | +2 (CRLF, no decl, no final EOL) | same |
| .../res/values-de/strings.xml | +2 (CRLF, decl, final CRLF) | same |
| .../res/values-es/strings.xml | same | same |
| .../res/values-ja/strings.xml | same | same |
| .../res/values-vi/strings.xml | same | same |
| .../res/values-zh-rCN/strings.xml | same | same |
| .../res/values-zh-rTW/strings.xml | same | same |
| .../test/.../NativeImportKeepAliveTest.kt | arity, +T1..T6 | :258-277, append |
| .../test/.../NativeRestoreLineTest.kt | new, T7..T17 | new |
| .../test/.../NativeStreamsLinkageTest.kt | new, T18 | new |

The issue said "3 to 4" Kotlin decision files. The Rust JNI, the attributes, the 8 string files (MC-14446) and 2 new test files keep the 1,459-line `KeepAliveNoticeTest` out of the diff. Session records (`Agents/mc/nativerestore2.md`, `Agents/stages/2504/STAGE_HANDOFF.md`) belong to the session.

Consumers, COMPLETE for these patterns (rev 2 grep plus Gate 1's independent grep of 25 files):
- `nativeJobBytes`: definition, KeepAliveService.kt:569 and NativeImportKeepAliveTest.kt:264 and :269-276.
- `NoticePlan(`: only KeepAliveNotice.kt:609.
- `noticePlan(` / `KeepAliveDisplay(`: signatures unchanged.

## Invariants and compatibility
- No persisted state and no format change (`.bin`/`.rtb`, MC-175/223/774/350). The JNI is in-app only.
- Lock lifetime is bounded:
  - a 1 h timeout on every acquire (:605-607);
  - release at -1, since `copying` clears on every exit including a panic and a failed spawn (native_rtb_restore.rs:1133, :1208-1217, :1232);
  - release at a 1 h stall;
  - `serviceGone` on `onDestroy`/`onTimeout`;
  - process death ends both the job and the lock.
- Only the three native counters reach `poll`; no page input does (MC-14291).
- Main thread: the JNI calls are atomics only, and every Handler and gate field is main-thread only.
- **No notify after a stop was requested, and none before the first successful `startForeground`** (D10). There is one restore chain, and it is never pending after a stop request.
- MC-14441: the line shows while `copied >= 0`, in front or hidden. The page plan returns on the first build after -1.
- MC-14442: the restore plan and its public version have no action, and the page stop is deferred by the term.
- MC-14444: the restore plan wins over any page plan, a reply plan included.
- MC-14446: strings come from the phone's locale. The page's other lines follow the app language, so the two can differ; that is accepted by the ruling.
- Compatibility guards: the existing NativeImportKeepAliveTest (arity only), KeepAliveNoticeTest, KeepAliveHandOffTest and NativeReplyNoticePolicyTest pass unchanged. Page plans get `progress == null`.

## Acceptance scenarios
- **S1.** The term is -1 only when all three readers are -1; 0 counts as running; the sum saturates.
- **S2.** A restore-only count takes the lock (1 h) and progress re-takes it.
- **S3.** The lock is released at -1 and at a 1 h stall.
- **S4.** LINGER and an untapped STOP are deferred during a restore and run once at the first -1 poll.
- **S5.** The percent follows the D5 order: floored, 100 only when copied >= planned, null without planned bytes, no overflow and no division by zero.
- **S6.** The line exists exactly while copied >= 0.
- **S7.** While a line exists, the shown plan is the restore plan, even over a stoppable reply plan or with no page plan. It has no action, no chronometer, no icon, no target and no big text.
- **S8.** With no line, the shown plan is the page plan itself.
- **S9.** A repost happens exactly when posting is allowed and the line changed.
- **S10.** The bar is determinate 0..100 with a percent and indeterminate without one. Page plans carry no bar.
- **S11.** Posting is allowed only after the foreground start and never again after a stop request.
- **S12.** The chain is pending only when posting is allowed and the last built card shows a line.
- **S13.** Every `NativeStreams` native method has a `#[no_mangle]` Rust export of the matching `Java_` name, and the reverse.
- **S14 (pending claim, F3's first device run).** The same works on a minified build, with positive observations (O2).

## Required tests
All rows are JVM tests under `:app:testUniversalDebugUnitTest` unless stated otherwise. Every stub-base failure is DESIGNED, NOT DEMONSTRATED until the coder records it in scratch.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T0 | existing NativeImportKeepAliveTest (arity +`-1`), KeepAliveNoticeTest, KeepAliveHandOffTest, NativeReplyNoticePolicyTest | compatibility guard (passes before and after) | n/a | existing |
| T1 | S1 `job_bytes_sums_three_terms_minus_one_only_when_none_runs`: (-1,-1,-1) -1; (-1,-1,0) 0; (-1,-1,9) 9; (5,7,9) 21; (MAX,-1,1) MAX; (-1,1,MAX) MAX | regression reproducer | 92e3b4249 + Step 2 stub (r ignored): `(-1,-1,0)` gives -1 | values |
| T2 | S2 `a_restore_only_count_takes_the_lock_and_progress_retakes_it` | regression reproducer | stub: `lock.held` false | JobEnv + `restoreBytes` |
| T3 | S3 `a_restore_end_releases_the_lock` | regression reproducer | stub: the first `assertTrue(held)` fails | JobEnv |
| T4 | S3 `a_stalled_restore_releases_after_the_timeout_and_keeps_the_stop_deferred` | regression reproducer | stub: `pageStop(LINGER)` true | JobEnv |
| T5 | S4 `a_page_stop_during_a_restore_is_deferred_and_runs_once_when_it_ends` (STOP and LINGER; a second -1 poll is false) | regression reproducer | stub: `pageStop` true | JobEnv |
| T6 | S1/S2 `overlapping_restore_and_export_hold_until_both_end` | regression reproducer | stub: export -1 releases and `poll` is true early | JobEnv |
| T7 | S5 `restore_percent_floors_clamps_and_reaches_100_only_at_the_end`: `restorePercent` 0/1000 0; 995/1000 99; 1000/1000 100; 1500/1000 100; 1/3 0; 2/3 66 | regression reproducer | Step 3 stub (null): `assertEquals(99, ...)` fails | values |
| T8 | S5 `restore_percent_is_null_without_planned_bytes`: (5,0), (5,-1), (-1,10) | compatibility guard on the stub (null); kills M10 | n/a, passes on stub | values |
| T9 | S5 `restore_percent_has_no_overflow_and_no_zero_division`, by the D5 large branch capped at 99: (MAX-1, MAX) 99 (the raw quotient 100, capped); (MAX/2, MAX) 50; (MAX, 1) 100; (MAX/100+1, 50) 100 (no ArithmeticException) | regression reproducer | stub null fails the first case | values |
| T10 | S6 `restore_line_exists_exactly_while_copying`: `restoreLineOf` (-1,5) null; (0,-1) `RestoreLine(null)`; (5,10) `RestoreLine(50)` | regression reproducer | stub null fails (0,-1) | values |
| T11 | S7 `restore_plan_replaces_a_stoppable_reply_plan_with_no_action`: `shownNoticePlan(RestoreLine(42), title, 33) { noticePlan(notice(GENERATING, stopLabel="Stop", identity=alice, startedAtMs), false, 33) }`; asserts title, text "", actionLabel null, publicVersion.title and actionLabel null, chronometer false, largeIconKey null, target null, bigText null | regression reproducer | stub returns `pagePlan()`: actionLabel "Stop" | real `noticePlan` output (MC-329) |
| T12 | S7 `restore_plan_without_a_page_plan_has_the_line_title_and_no_action`: `shownNoticePlan(RestoreLine(null), title, 33) { null }` | regression reproducer | stub returns null: `assertNotNull` fails | values |
| T13 | S8 `the_page_plan_returns_unchanged_when_no_restore_copies`: `shownNoticePlan(null, ...) { page }` `assertSame` page | compatibility guard (passes on stub); kills M11 | n/a | real `noticePlan` output |
| T14 | S9 `restore_line_repost_only_when_allowed_and_changed`: `restoreLineRepostWanted` (false, L41, L42) false; (true, L41, L41) false; (true, L41, L42) true; (true, L41, null) true; (true, null, L0) true | regression reproducer | stub false: (true, L41, L42) fails | values |
| T15 | S10 `restore_bar_is_determinate_with_a_percent_and_indeterminate_without`: `restoreNoticePlan(RestoreLine(42), t, 33).progress == NoticeProgress(100, 42, false)`; `RestoreLine(null)` gives `(100, 0, true)`; a real `noticePlan(...)` has `progress == null` | regression reproducer (first two); guard (last) | stub progress null fails the first | values + real `noticePlan` |
| T16 | S11 `post_gate_opens_at_the_foreground_start_and_closes_for_good_at_a_stop`: new gives false; `foregroundStarted` gives true; `stopRequested` gives false; `foregroundStarted` again stays false; a gate stopped before any start stays false after `foregroundStarted` | regression reproducer | stub always true: the first assert fails | values |
| T17 | S12 `restore_chain_is_armed_only_while_allowed_and_a_line_is_shown`: `restoreLineDelayMs` (true, L5) 2000; (false, L5) null; (true, null) null; (true, RestoreLine(null)) 2000 | regression reproducer | stub null fails the first | values |
| T18 | S13 `native_methods_match_the_rust_exports`. The left side is the `NativeStreams::class.java.declaredMethods` names with `Modifier.isNative`; the class literal does not initialise the class. The right side is regex `#\[no_mangle\]\s*\r?\n\s*pub extern "system" fn Java_io_github_yor42_risutanium_NativeStreams_(\w+)\(` over lib.rs. Sets equal, both contain `cancelChatStreams`, size >= 10. lib.rs is `$RISU_LIB_RS` if set, else the first ancestor A of `user.dir` with `A/gen/android` present, using `A/src/lib.rs`. A missing file FAILS (never skips). | compatibility guard (8 = 8 on base, 10 = 10 after); kills ML1-ML3 | n/a | the real lib.rs and the compiled class |
| R1 | `cargo test --lib native_rtb_restore` | compatibility guard | n/a | existing |
| R2 | `cargo check --lib` / `--all-targets` / `--lib --target aarch64-linux-android` | diagnostic (no new warning) | n/a | n/a |
| D1 | `llvm-nm -D --defined-only` on an Android `libalib.so`, grepping both symbols | diagnostic, optional in F2; part of O2 | n/a | real build |

On plain 92e3b4249 no reproducer exists: the symbols are absent, and a compile failure does not qualify. The stub bases are the honest pre-fix bases.

T18 visibility (N2a, advisor NEXT INVESTIGATION 3):
- **CI.** Yes. ci.yml:247-248 runs Gradle in `src-tauri/gen/android` of the full checkout, and the Test task's working dir is the `app` module (REASONING: Gradle default, not overridden in build.gradle.kts), so `src-tauri/src/lib.rs` resolves.
- **The 1033 scratch copy.** It may lack `src-tauri/src`. The session sets `RISU_LIB_RS` to the worktree's lib.rs, which the Test JVM inherits from the Gradle environment. A run without it fails loudly rather than passing.

## Mutants to kill
| id | mutation (one rule) | test that must fail |
|---|---|---|
| M1 | `nativeJobBytes` drops `restoreBytes` | T1, T2, T5 |
| M2 | restore term counted only when `> 0` | T1 |
| M3 | restore term added without saturation | T1 |
| M4 | `poll` keeps the lock at bytes < 0 | T3 (existing tests already kill it; not new coverage) |
| M5 | stall release removed | T4 (likewise) |
| M6 | `pageStop` true while copying | T5, T4 (likewise) |
| M7 | restore plan copies the page plan's action | T11 |
| M8 | public version keeps an action | T11, T12 |
| M9 | percent unclamped (no 100 bound, no 99 cap) | T7 (1500/1000), T9 (MAX-1/MAX) |
| M10 | planned 0 gives 0 instead of null | T8 |
| M11 | `shownNoticePlan` ignores the page plan when `restore == null` | T13 |
| M12 | percent rounded instead of floored | T7 (995/1000) |
| M13 | `restoreLineRepostWanted` ignores `allowed` | T14 |
| M14 | `restoreLineOf` gives a line at copied -1 | T10 |
| M15 | `copied * 100 / planned` in every range | T9 (MAX/2 over MAX) |
| M16 | large branch evaluated before `copied >= planned` | T9 ((MAX/100+1, 50) throws) |
| M17 | `foregroundStarted` reopens after a stop | T16 |
| M18 | `stopRequested` does not close | T16 |
| M19 | gate starts open | T16 |
| M20 | `restoreLineDelayMs` ignores `allowed` | T17 |
| M21 | `restoreLineDelayMs` arms with no shown line | T17 |
| M22 | restore plan `progress` null | T15 |
| M23 | `progress.indeterminate` false for an unknown percent | T15 |
| M24 | `noticePlan` sets a non-null `progress` | T15 (page row) |
| ML1 | Rust export misnamed (`..._nativeRestoreCopiedByte`) | T18 |
| ML2 | Kotlin external renamed | T18 |
| ML3 | `#[no_mangle]` removed from one new export | T18 |

Not killable by a repository test. These are a Gate 2 diff checklist and, where observable, the O2 device rows:
- a `markStopRequested()` call missing at any of the six D10 sites;
- `repost()` not consulting the gate, or the gate opened inside `buildNotification`;
- `syncRestoreTimer()` missing after `repost()` or after `startForegroundNow()`;
- the poll's first-sight call missing;
- `setProgress` not applied;
- the service lambda omitting the restore reader;
- copied and planned exports swapped (O2 "percent rises");
- the once-per-process warning flag.

## Risks and trade-offs
- **Hidden restore.** The chain runs on main-looper posts while the lock holds the CPU. Without the lock (stall or `onTimeout`), the job and the line pause at CPU suspend; F5 measures this.
- **API 35 dataSync timeout** (targetSdk 36, so 6 h is reachable for this job).
  - `onTimeout` marks the stop, calls `serviceGone` and stops.
  - The job continues unlocked, and the page maps it to "system limited" (F3).
  - A later service start resumes the lock and the line.
- **Between a stop request and `onDestroy`, the policy poll may still fire.** In `onTimeout` it can re-take the lock until `onDestroy` releases it again, a millisecond-scale window. This is existing and bounded; not changed here (advisor N1).
- **Sticky gate.** The gate assumes every recorded stop request ends the instance:
  - `stopSelf()` stops regardless of start id;
  - `stopSelfResult` is recorded only when true;
  - `stopService` stops an unbound service, and nothing binds it.
  - A start issued after the stop creates a new instance with its own gate. That is REASONING from AMS behaviour and was not executed. If an instance ever survived a stop request, it would keep its last card until it ends; F3's device rows would show a frozen card.
- **Stalled card (MC-14445, scope cut, follow-up #2528; related #2522).** On a blocked read `copying` never clears. The lock is released after 1 h, but the card keeps its last percent with no Stop until the activity ends or, on API 35+, the dataSync limit is reached. Bounded in battery, unbounded in card time. Not specified by F2.
- **Concurrent reply (MC-14444).** The reply card and its Stop are hidden during the copy; the reply is stopped in the app. This line goes in the PR body.
- **Stale Stop intent.** A tap on a card posted before the line took over reaches `enterStopTap`. A page STOP inside 10 s is honoured as for a native import (MC-14442). With no action shown, this needs a tap that races the repost; accepted.
- **Phone versus app language (MC-14446).** The restore line can be in a different language from the page's other cards.
- **Android 14+ swipe.** A dismissed foreground card is reposted at the next percent change. That is UNCHECKED; it becomes an F5 observation.
- **JNI linkage.**
  - T18 catches name drift on host.
  - R8 keeping native names in release rests on the default `proguard-android-optimize.txt` keep (REASONING, not opened) and on the existing natives working in release builds.
  - It is closed only by O2.
- **Gate in `repost()` widens Gate 2's surface.** Every existing notify path now passes through it. Gate 2 checks the six sites and the open point by diff.

## Answers to Gate 1 and advisor
| Finding | Disposition |
|---|---|
| G1 F1 (pending check reposts after a stop) | ADDRESSED: D10 gate at `repost()` and the chain; `markStopRequested` at all six sites (the four Gate 1 named, plus `endIfWanted` true and the companion `stop`); `removeCallbacks(restoreLineCheck)` there; the invariant is reworded; T16, T17, M17-M21. |
| G1 F2 (only en and ko) | ADDRESSED: MC-14446 (product ruling); Step 4 translator; 8 files listed with per-file EOL facts. |
| G1 F3 (stub base indeterminate) | ADDRESSED: the stub base is defined above, and each T7-T17 row names its call and its failing assert. |
| G1 F4 (D5 order, zero division) | ADDRESSED: D5 order 1-4; "floor within one, capped at 99"; T9 gains (MAX, 1) and (MAX/100+1, 50); M16. |
| G1 F5 (T9 cap wording) | ADDRESSED: the T9 description names the 99 cap; M9 and M15 are killed by distinct cases. |
| G1 F6 (planned premise) | ADDRESSED: D4 cites :471 and :477. |
| G1 Q1 (device or app language) | ADDRESSED by MC-14446 (phone language). |
| G1 improvement: arm from build | ADDRESSED: D6 and N4. |
| G1 improvement: `countLineCheck` same window | ADDRESSED: the gate in `repost()` covers it (MC-091 shared cause, D10). |
| G1 improvement: `OrNone` log spam | ADDRESSED: D13, once per process. |
| Adv insight 1 / N1 | ADDRESSED as G1 F1; the gate is pure and JVM-tested. |
| Adv insight 2 (`built` too early) | ADDRESSED: the gate opens only on the `true` return of `startForegroundNow`. |
| Adv insight 3 / N3a (reply priority) | ADDRESSED by MC-14444 (product ruling), D3. |
| Adv insight 4 / N3b (stalled card) | ADDRESSED as a risk: MC-14445 is a scope cut with follow-up #2528 and is not cited as spec; MC-14405 is not cited. |
| Adv insight 5 / N2 | ADDRESSED: (a) T18 in CI; (b)-(d) the O2 blocking pending claim on a minified measure build. |
| Adv insight 6 (D5 rationale) | ADDRESSED: D5 note. |
| Adv N4 | ADDRESSED: D6. |
| Adv N5 | ADDRESSED: D11, bar in `NoticePlan`. |
| Adv header :54-56 | ADDRESSED: D12. |
| Adv "M4-M6 not new coverage" | ADDRESSED: marked in the table. |
| Adv repost/poll consult the gate | `repost()`: taken (D10). Poll: not taken; named in risks. |
| Adv DO NOT list | Respected: no page or `noticePlan` route for the line, not in `KeepAliveDisplay`, no 2 s policy poll, no packed JNI read, O2 not closed on D1 or a debug build, MC-14405 not cited, tag unchanged. |
| Adv uncertainty: swipe on 14+ | Carried to F5 (Risks). |

## Premises
| Premise | Status |
|---|---|
| Service: poll, hide poll, first poll, `onDestroy`, `onTimeout`, the stop sites (:101, :234, :258, :337, :378, :685), `repost` the only notify (:371), build, action from plan (:515) | REOPENED: KeepAliveService.kt whole |
| Policy shape and the two-term sum | REOPENED: NativeImportKeepAlive.kt whole |
| `NativeStreams` natives (8) equal the lib.rs `Java_` exports (8), each preceded by `#[no_mangle]` | REOPENED: NativeStreams.kt whole; lib.rs:757-870; grep of the worktree (lib.rs is the only source) |
| `NoticePlan` built once with named args; no test constructs it | REOPENED: KeepAliveNotice.kt:516-627; test-tree grep |
| `countTimerDelayMs` idiom | REOPENED: KeepAliveNotice.kt:197-202 |
| Restore counters: semantics, reset only in `open`, refused while copying | REOPENED: native_rtb_restore.rs:440-458, :471, :477, :534, :955, :982, :1204, :1243-1267 |
| Locale files: 8 exist; all CRLF; values/ko have no decl and no final EOL; the other six have a decl and a final CRLF; no BOM | REOPENED: byte scan of all 8 |
| Page `keepAliveRestoring` in 8 locales | REOPENED: src/lang grep |
| Release minified, measure is release + suffix | REOPENED: build.gradle.kts:40-48, :98-111 |
| CI Gradle working dir and task | REOPENED: ci.yml:247-248 |
| Gradle Test working dir = module dir; R8 default keeps native names; AMS ends the instance after each recorded stop | REASONING, not executed (Risks) |
| F1 shared claim, export refused while restoring | INHERITED FROM SIZING (Agents/stages/2503/STAGE_HANDOFF.md) |
| Hidden native thread needs the lock at screen off | INHERITED FROM SIZING (section 4.3) |
| Gradle scratch recipe (JDK 17) and NDK env | INHERITED (Agents/stages/1033/STAGE_HANDOFF.md:13, :142) |

## Open items
- **O1 (layout, not blocking).** Title-only card, kept. Gate 1 found it a fair reading.
- **O2 (required pending claim, BLOCKING for F3's first device run).** The session writes it into `Agents/stages/2504/STAGE_HANDOFF.md` as a required pending claim. On a minified measure build (release type, `.measure` suffix), during a real restore copy:
  1. logcat shows `Restore line shown` once and, at the end, `Restore line ended`;
  2. `dumpsys power` lists `risutanium:nativeImport` held during the copy and not after;
  3. the card's percent is low at first sight and higher at a later read (this rules out swapped exports, which would read 100% at once);
  4. there is no `Native restore progress unavailable` warning;
  5. optionally, D1 `llvm-nm` on that build's `libalib.so` shows both symbols.

  F2 cannot run it: no job starter exists until F3.
- **Verification commands.**
  - Gradle in the 1033 scratch copy with `RISU_LIB_RS` set:

    ```
    gradlew.bat :app:testUniversalDebugUnitTest --tests *NativeImportKeepAliveTest* --tests *NativeRestoreLineTest* --tests *NativeStreamsLinkageTest* --tests *KeepAliveNoticeTest* --tests *KeepAliveHandOffTest* --tests *NativeReplyNoticePolicyTest* --rerun-tasks
    ```

    Then the whole task once.
  - The Step 1 cargo set.
  - Stubs and mutants run in scratch only.
- **Gate routing.** The issue rates this Tier 2 critical, so Gate 2 is `opus-reviewer`, naming the lock-lifetime contract and the D10 no-post-after-stop contract.
- **Kinds.** No decision is proposed here. MC-14444 and MC-14446 are product rulings used as spec; MC-14445 is a scope cut, used only in Risks.

Artifacts: C:\Users\yor42\AppData\Local\Temp\nr2\design2\PLAN.md (this file). No repository writes.

## Gate 1 round 2 addendum (EDITORIAL, applied by the orchestrator)
- E1: T18 runs in CI on this PR because it touches `src-tauri/gen/android/**`; a later lib.rs-only rename would not trigger it (`ci-relevance.sh` `is_android`). Not widened here; recorded as a leftover for lane A.
- E2: D10 item 1 (deferred-stop branch of `nativeImportPoll`) marks the stop only after `KeepAliveService.stop(...)` returns without throwing (or relies on the companion's `live` mark), never before.
- E3: order inside `startForegroundNow`: build, `startForeground`, `postGate.foregroundStarted()`, then `syncRestoreTimer()`. Gate 2 diff checklist item.
