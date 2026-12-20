# #2396 sizing: keep the .rtb restore running when the Android app loses focus

Refs #2396, #2111. Docs-only investigation (Tier 2 prep, `prepare-gate`). No application code changed and no device touched in this session. Base `origin/main` `c482f7915`. Raw traces (native investigator dispatches `2396-js`, `2396-native`, both read-only and source-only, none executed): [TRACE-js.md](TRACE-js.md), [TRACE-native.md](TRACE-native.md). Every claim below is **source-read** unless it says MEASURED (from the cited findings) or UNMEASURED. Nothing here is a decision; section 8 lists the questions.

## 0. Result in six lines

1. **The ticket's premise is partly stale.** A `.rtb` restore on Android **already** takes (a) the keep-alive foreground service (dataSync) and (b) a screen-on hold. `beginBusy('backupLoad')` (`src/ts/process/memory/busyActions.ts`, in the `beginBusy` body) starts an in-flight `busy` token and, for `backupLoad`, `holdKeepScreenOn()`; the page's keep-alive consumer mirrors in-flight kinds to `KeepAliveService`. The screen hold was added by #2145 (`4287ad685`, 2026-12-17, in `origin/main`). The issue text ("only used by memory busy actions") predates or overlooks it.
2. **Whether the service actually ran during the failures is UNMEASURED.** Neither the Note 9 run I (Findings 2026-12-16 section 5) nor the Fold 7 E3 run (Findings 2026-12-18 section 3) recorded service state, and the E3 profile gives `appVer` 0.1.3 but no commit, so it cannot be told whether that build held the #2145 screen hold. This decides the ticket: "add a service" (already there) versus "make the existing service effective".
3. **A foreground service does not keep the page running by itself.** Source: the service "holds no work of its own" and mirrors page state; nothing calls into a frozen page; the repo sets no renderer policy. Docs: the WebView renderer priority defaults to IMPORTANT regardless of visibility, so the OS priority of the renderer is not obviously the cause; the layer that stops the page (Chromium hidden-page behaviour, WebView pause, process freezing) is UNMEASURED (Findings 2026-12-18 section 3).
4. **The restore is a page-driven JS loop** (page awaits source reads, invokes `put_assets_batch`; Rust keeps no job state). Correctness survives a freeze: the copy is idempotent by plan-level diff (existing equal assets are skipped), and both measured runs resumed on return. What a freeze costs is **time** (6.9 of 15 min on the Fold 7), not data.
5. **Smallest coherent first step is observation, not code:** one Note 9 probe pass (section 6) says which of three mechanisms stops the page, and that selects among the options (section 4). Two cheap, independent code items are safe to stage regardless: a restore-specific notification title and the 2 h busy-token expiry gap.
6. Six product questions go to lane A (section 8); none is decided here.

## 1. What suspends the page and what keeps native work alive

| Layer | State today (source) | Effect while the app is behind or the screen is off |
|---|---|---|
| Restore loop | JS in the page: `runRtbRestore` (`rtbRestoreEntry.ts`) -> `copyRtbEntries` (`rtbRestoreCopy.ts`) -> asset pipeline -> `invoke('put_assets_batch')` (`asset_batch.rs`, up to 4 threads, stateless per call). No behavioural `visibilitychange`/`pagehide` handler (`rtbRestoreLog.ts` registers a visibilitychange listener that only records the event for the MEASURE log). Cancel is locked from the copy start. | If the page does not run, the restore does not advance. MEASURED: Note 9 run I, counter flat for 12 consecutive 30 s samples with the screen off and again with Home; Fold 7: about 355 s with no progress, no timer rows (page JS not running). |
| Keep-alive service | `KeepAliveService`, foreground type `dataSync`, `stopWithTask="true"`, notification "Working..." for busy-only work (no Stop action), started once the page mirrors in-flight kinds; token max age 2 h (`BUSY_TOKEN_MAX_AGE_MS`). | Keeps the app process at foreground-service priority (Android docs: a foreground service in the same process holds the whole process at elevated priority after the activity stops). Does not call into the page. |
| Wake lock | `PARTIAL_WAKE_LOCK` only for native `.bin` import copy and native export write, decided from Rust byte counters (`NativeImportKeepAlive`). | **None for the `.rtb` restore** (no Rust counter feeds it: the restore's writes are stateless batch calls). A screen-off CPU suspend is therefore not prevented for the restore. |
| Screen-on hold | `FLAG_KEEP_SCREEN_ON` on the window via `holdKeepScreenOn()` for `backupLoad`; released on `pagehide`. | Only effective while the activity is visible: prevents the screen timeout, does nothing for the power button or for another app taking focus. |
| WebView | Repo comment (`BarColorGate.kt`): the Wry activity calls `WebView.onPause`/`onResume`; a paused WebView is not composited. The repo sets no `setRendererPriorityPolicy`. Docs: default is IMPORTANT regardless of visibility. | Page visibility becomes `hidden` (MEASURED, Fold 7 at 82.5 s). Whether Chromium then throttles or freezes page tasks, and why it went from 3-5x slower to a full stop after about 60 s, is UNMEASURED. |
| Android platform | Foreground-service types: dataSync is time-limited on API 35 and later (about 6 h in a rolling 24 h, shared by the app's dataSync services, reset when the app returns to the foreground; `Service.onTimeout` must stop the service within seconds or the app is crashed; starting one with the budget spent throws). The repo handles `onTimeout` (`KeepAliveService.kt`, tells the page via `__risuTaniumKeepAliveTimeout`). A foreground service cannot be started from the background. | Fold 7 (Android 17) is subject to the cap; Note 9 (Android 10) is not, so the Note 9 cannot exercise it (the cap can be shortened with `adb shell device_config put activity_manager data_sync_fgs_timeout_duration <ms>` on a 15+ device; Tab S9 asked). |

Sources for the Android rows (checked 2026-12-20): developer.android.com `develop/background-work/services/fgs/timeout`, `.../fgs/service-types`, `about/versions/15/behavior-changes-15`, `topic/performance/memory/guide/process-splitting`, `reference/android/webkit/WebView` (renderer priority policy). The docs did not state the default of `waivedWhenNotVisible` explicitly; the "priority IMPORTANT regardless of visibility" statement is explicit.

## 2. Three candidate mechanisms for the freeze (decides the option)

| ID | Mechanism | What it predicts | Which option addresses it |
|---|---|---|---|
| M1 | CPU suspend of the process while the screen is off (no wake lock) | Home arm (screen on) keeps running; screen-off arm stops. Contradicted for the Home arm: MEASURED Note 9 stalled with Home too (screen on). Not contradicted for the screen-off arm. | C (wake lock) |
| M2 | Chromium/WebView page throttling or freeze when the page is hidden | Both arms stall; CDP reads may still answer (they did on the Note 9: the JS thread was alive but the loop starved or throttled); Fold 7 timers stopped entirely. | D (audible page) or F (move the loop native); not B, C or the service itself |
| M3 | Renderer deprioritised by the OS | Whole process slow first (MEASURED: first hidden minute 3-5x slower on the Fold 7, CPU-only CRC 2.5x), then stop. Docs say renderer priority is IMPORTANT by default, so M3 alone is not expected. | A renderer-priority policy change is not indicated by docs; observe first (P5) |

A mixture is likely (the Fold 7 shows a 60 s slowdown, then a stop). **UNMEASURED which; the probes in section 6 separate them.**

## 3. Existing pieces and what each would cost to reuse

- `keepAliveService.ts` + `KeepAliveService.kt`: already carries the restore (via the busy token). Reuse as is. Gaps: title is the generic "Working..." (`keepAliveWorking`, `en.ts`), no restore-specific text; no progress text (the payload carries `text` only for chat replies); the busy token expires after 2 h while a restore may run longer (the 450k real run took hours on the Note 9, Findings 2026-12-16); no Stop action (Cancel is page-side, locked during copy).
- `keepScreenOn.ts`: already used; fine as is (note it is cleared on `pagehide`).
- `src/ts/keepAliveAudio.ts` (silent tone): used only by `App.svelte`, which returns early on Android because the foreground service replaced it (consistent with MC-260 item 3, MC-254 and MC-255, which hide the web setting on Android and keep the tone web-only; the skip itself is `App.svelte`'s own choice, not a stated ruling). Reuse during restore departs from that Android arrangement for this work kind; effectiveness inside the Android WebView is UNMEASURED.
- `runKeepAlive.ts`: per-Utility-run token and notice; not related to restore; no reuse needed. Its invariant (the system refuses a foreground-service start from the background) matters: a restore started while hidden (boot restore `rtbBootRestore.ts`, opened file) may never get the service.
- `NativeImportKeepAlive.kt`: Rust-counter-driven wake lock with a 15 s poll. Could cover the restore only if a Rust atomic fed by `put_assets_batch` were added as a third term of `nativeJobBytes` (new JNI function, `lib.rs`, `asset_batch.rs`). It follows the rule "no page input takes the lock" (the file's own header); a page-driven lock would break that rule.

## 4. Options, sizes and tiers (MC-2746)

| ID | Option | Changes | Size and tier | Persisted state, MC-350 | Fixes |
|---|---|---|---|---|---|
| S0 | Observation pass first (section 6). No code. | Optional MEASURE-log field for service state (Tier 1) | Tier 0 device pass (+ Tier 1 if the log field is wanted) | none | picks M1/M2/M3 |
| A | Do nothing beyond the notice line already shipped (`restoreKeepAppInFront`) | none | none | none | nothing new; the user is told |
| B | Restore-specific foreground notice: a title such as a restoring wording instead of "Working...", plus lifting the 2 h token expiry for `backupLoad` (restore token follows the restore, with a separate long ceiling) | `keepAliveService.ts` notice mapping, `busyActions.ts` (token age per kind), `en.ts` + 7 locales (MC-058), `localeParity` | **Tier 1**, about 4 TS files + 8 locale files, no native change; **but** changing busy-token semantics touches the shared `beginBusy` path (14 busy kinds, 6 `backupLoad` begin sites (10 references)): keep the change scoped to the `backupLoad` kind | none | Wording (question 2) and the 2 h gap; does **not** keep a frozen page running |
| C | Partial wake lock for the restore, driven by a new Rust progress counter | `asset_batch.rs` atomic, `lib.rs` JNI getter, `KeepAliveService.kt`/`NativeImportKeepAlive.kt` third term, JVM and Rust tests | **Tier 2** (three layers, new native contract; not a critical persisted contract) | none | Only M1 (screen off). Does not help the Home arm. MC-1501 (no partial wake lock, CHORE-722 R4) says "revisit only if a stall is seen", and MC-5419 amends it to allow a wake lock for native import held only while the import runs: a stall was seen, but for M1 only |
| D | Keep the page "audible" during restore on Android (reuse `keepAliveAudio`) | `App.svelte`/restore start path, audio start in a user-gesture context, `en.ts` if a label is needed | **Tier 1 to 2**, effectiveness UNMEASURED; departs from the Android arrangement of MC-260 item 3 for this kind; audio focus and media-notification side effects on the phone are untested | none | M2 only if the WebView honours audible-page exemption (UNMEASURED) |
| E | Suspend-tolerant restore: persisted resume cursor so a killed process does not re-read from zero | New persisted state in the restore shell and `rtbRestoreHold.ts`/install marker; interacts with commit order and the Store2 marker | **Tier 2, critical contract** (persisted read/write and durability order): `opus-reviewer`, advisor challenge | **Yes**: new durable format (MC-350 forward-read applies once an MVP is installed; MC-011 says do not design recovery for already-corrupt fork state) | Process kill (swipe from recents stops the service via `stopWithTask`, and LMK), not a freeze. A freeze already resumes by itself |
| F | Move the copy loop native (Rust job with its own state, page only polls) | New Rust job, JNI, progress surface, cancel path, rewrite of `rtbRestoreCopy.ts` pipeline | **Tier 2 at the top end, bounded subsystem rewrite (MC-697, MC-777)** with sizing packet of its own; not recommended now | none beyond E-like counters | M1, M2 and M3 all (page not in the path) |
| G | Honest in-app guard: when the restore sees the page hidden, show a one-line "paused while the app is in the background, return to continue" state on the card (and in the foreground notice) | `rtbRestoreEntry.ts` visibility listener (state only, no behaviour change), card copy, `en.ts` + 7 locales | **Tier 1** | none | Does not fix the freeze; tells the truth about it; pairs with B |

**Recommendation to put to the maintainer (not a decision):** S0 first; stage B + G as one Tier 1 ticket independent of S0's outcome (wording and expiry gap are true regardless of mechanism); then C if P2/P4 show a wake lock restores progress with the screen off, D only if P6 shows an audible page keeps progressing when hidden; hold E and F unless a kill (P7) or an unfixable M2 is shown. This matches the maintainer's 2026-12-20 comment on the issue ("guard wanted").

## 5. Persisted state and MC-350 impact

- B, C, D, G add no persisted state and no format. Only `en.ts` keys and seven locale files (MC-058, translator role).
- E would add durable resume state. It is a critical contract: `opus-reviewer`; ordering with the install marker (`rtbRestoreInstall.ts`), the hold (`rtbRestoreHold.ts`) and GC. From the first release-signed MVP install on, a later build must read it in place (MC-350) and keep what it cannot read; the fork has never shipped before that (MC-011).
- No option changes `.bin` or `.rtb` byte format (MC-175, MC-774, MC-223 unaffected).

## 6. Note 9 probe rows (S0; no repo change; Fold 7 never touched; Tab S9 asked)

Device rules: `docs/workflow/live-checks.md` "Device and PC checklist" and memory entries for the Note 9 (playground since 2026-11-13, adb guard, own ports, synthetic data only). The fixture is the 100k-asset synthetic `.rtb` of run I (8,692 MiB), restored with the release APK (as in run I) and a MEASURE build (`-Measure` flags in `E3-RUNBOOK.md` section 7), each as its own row.

| Row | Arm | Observe | Separates |
|---|---|---|---|
| P1 | Start restore, wait 30 s, `KEYCODE_HOME`, hold 5 min, return | `adb shell dumpsys activity services io.github.yor42.risutanium` (is `KeepAliveService` foreground, type dataSync), `dumpsys notification` (card title), counter flat or advancing, in-app `restore-timing` visibility events | Whether the service runs during a Home'd restore (open observation 1) |
| P2 | Start, `KEYCODE_SLEEP` 5 min, wake | same, plus `dumpsys power` for wake locks held by the package | M1 |
| P3 | P1 with a **scratch** partial wake lock held through `adb` or a scratch build (never the repo tree) | counter advancing or flat | M1 versus M2 on the Home arm |
| P4 | P2 with the scratch wake lock | counter advancing or flat | whether C would help screen-off |
| P5 | During P1: `dumpsys activity processes` and `ps -A` for the app and the WebView renderer (`oom_adj`, state, cgroup) next to a foreground control | whether the renderer drops below the app process | M3 |
| P6 | Scratch build that plays the keep-alive tone during restore (Android), P1 | counter advancing or flat | whether D works at all |
| P7 | Swipe the app from recents during restore, reopen, restore again | does the service stop (`stopWithTask`), time to re-diff 100k existing assets, assets kept intact | E's value |
| P8 | A restore past 2 h (or a unit/scratch with a shortened `BUSY_TOKEN_MAX_AGE_MS`) | notification disappears at 2 h while the copy continues | the 2 h gap in B |

API 35+ foreground-service timeout cannot occur on the Note 9 (Android 10). The only device available for it is the Tab S9 Ultra (asked; `device_config` shortening) or an emulator row; the maintainer's Fold 7 is not touched by the session. A **maintainer-run** repeat of E3 on the Fold 7 would answer the original case: ask for the dumpsys service line before and after the app is left, and whether the Fold 7 build contained `4287ad685`.

## 7. Failure scenarios (for the plan and its tests)

1. Restore starts while hidden (boot restore, opened file): the foreground-service start is refused; the user sees no notification. Test: the page-side consumer handles a refused start without dropping the restore.
2. Restore longer than 2 h: token self-ends, notification and service stop while the copy continues (B must cover).
3. dataSync cap on API 35+ mid-restore: `onTimeout` stops the service and tells the page; today the user sees nothing restore-specific (question 6).
4. User swipes from recents (`stopWithTask`): process dies; restart re-diffs from zero (E's case); the install hold/marker guards a half state (existing).
5. Screen-hold released on `pagehide` while the activity is merely paused: the hold is gone on return until the next `beginBusy`; hold count is not re-taken (check, minor).
6. Visibility listener (G) fires during a normal short blip (0.74 s on the Fold 7): the card must not flicker; debounce.
7. Locale: a new `en.ts` key without all seven locales fails `localeParity`.
8. A wake lock (C) held after the restore ends or fails: the lock must drop when the counter is -1 or on stall timeout (existing policy provides 1 h timeout; a restore does not end with -1 today).

## 8. Product questions for lane A (recommendations; none decided)

1. **Observe first?** The code already starts the foreground service and the screen hold for a restore, so the ticket may be "make it effective" rather than "add it". Recommend: yes, run the Note 9 probe pass (section 6) before any native option; stage B+G (Tier 1) meanwhile.
2. **Notification wording** for a restoring state (today "Working..."): recommend a restore-specific title plus, if the maintainer wants, a "keep the app open" tail; wording goes through the `ui-copy` skill and is the maintainer's. Candidate shape only: "Restoring a backup" with the existing "keep this app in front" meaning; not final.
3. **Is a foreground service acceptable for restore?** MC-260 item 6 already chose "Imports, exports, backups" as a service work kind and the service already runs for restore; recommend treating this as settled and only confirming.
4. **Partial wake lock for restore** (option C): MC-1501 declined it (CHORE-722 R4) and said revisit if a stall is seen; MC-5419 amended it to allow one for native import only. Recommend: ask only after P2/P4 show it helps; no decision before.
5. **Guard versus suspend-tolerant restore:** the maintainer said "guard wanted" (2026-12-20). Recommend guard (B+G now, C or D only on probe evidence); suspend-tolerant (E, F) not unless P7 shows a kill problem.
6. **Behaviour at the 2 h token expiry and at the API 35 dataSync cap:** recommend the restore keeps going and the card says the system limited background running, rather than aborting; this is a user-visible error branch the maintainer decides.

## 9. Tests and acceptance (for the designer, Tier 1 items B and G)

- Unit: the keep-alive notice mapping gives the restore title for a `backupLoad`-only state and the generic title otherwise; `busyActions` token age for `backupLoad` outlives 2 h while other kinds keep 2 h (fake timers); mutants: restoring the old 2 h cap makes it fail.
- Unit: visibility handler sets and clears the paused line with debounce; the copy loop itself is unchanged (reproducer: a hidden then visible sequence does not change the counts).
- `localeParity` and a copy review (`ui-copy`).
- Regression guard for option C if later staged: JVM test for the third counter term in `nativeJobBytes` (saturation, `-1` handling); Rust test that the atomic resets at restore end.
- Device row after implementation: P1 plus P2 on the Note 9 with the new build, evidence as screenshots and `dumpsys` lines; PC-first where possible (`live-checks.md`).
- CI: B and G touch CI-covered files; this packet itself is docs-only and `Agents/stages/**` is imported by no CI-covered file (checked: grep of `src`, `.github`, `scripts` finds no reference to `Agents/stages/2396`).

## 10. Unverified inputs

- Docs checked through search results only (not the pages in full): the 6 h figure, the `onTimeout` window, and "stopped activity with a foreground service holds the process at elevated priority"; implementation must re-check on the target API.
- The statement that Wry calls `WebView.onPause` rests on a comment in `BarColorGate.kt`, not on the Wry source.
- Gate 2: fresh `doc-verifier` (dispatch `2396-g2`), 17 claims, 14 verified, 3 corrections applied above (backupLoad site count 6 not 8, restore-log listener, MC cites and MC-5419). Findings-file measurements, MC-350/MC-011 bodies and the traces were not re-verified by it.
- The two traces were each a single native investigator without an independent second read; I re-read `busyActions.ts` (the `beginBusy` body and the screen-hold lines), `NativeImportKeepAlive.kt`, `keepScreenOn.ts`, `restoreKeepLine.ts`, and the Findings sections 3, 7 and 8 myself, and confirmed #2145 is an ancestor of `origin/main`.
