# Findings 2026-12-14, window devphone2d: does the page apply a hidden streamed reply with Reply notifications OFF? (#2040)

Question (#2040, from `Agents/Findings-2026-12-14-devphone2.md` P2): with Reply notifications OFF, does the page apply a streamed reply that finishes while the app is hidden? Window 1 saw it applied while hidden (R21 in `Agents/Findings-2026-12-11-device-batch-b2-b4.md`); window 2 (run C1b, L1b, one rep) did not during 45 s hidden and applied it about 4 s after the return. Goal: settle it with repeated reps and the keep-alive state read, and say whether it matters for #1867's design.

## Verdict (summary)

- **Answered under the tested conditions, not settled for every state: the page applied the reply while hidden, with notifications OFF and ON alike.** In 20 of 20 valid reps (10 OFF, 10 ON; 10 hidden by HOME, 10 by screen off) the page logged the reply end while hidden, and the streamed text was in the page before the return in 19 of 20 (S1 rep 1 showed no marker rise while hidden; its reply was on screen once after the return). In every rep the page logged `Page notice savePending` (the page handled the reply end) while hidden, and CDP answered at every hidden sample. No rep showed a frozen page, a renderer loss or a stall.
- **The Reply-notifications setting changed only the native notice.** `Reply notice posted natively` appeared in all 10 ON reps and in none of the 10 OFF reps. The keep-alive foreground service started on the send and ended about 10 s after the reply end in every rep, OFF included, which matches the source (keep-alive is started from in-flight work and does not read the setting).
- **Window 2's single OFF observation was not reproduced in 10 OFF reps.** It stays unexplained. One hypothesis (INFERENCE, not shown) is a measurement artifact: the chat DOM marker count is not a monotone "applied" measure (it fell from 8 to 7 after the return in 9 of 10 screen-off reps and in 3 of 10 HOME reps (H2 reps 3 to 5), and rep 1 of S1 showed a delta of 0 although the reply was on screen once and `savePending` was logged). Window 2 did not read the `KeepAliveService` logcat tag, so it has no second signal. Counter-points to that hypothesis: the fall seen here happens at counts of 7 to 8 markers while window 2's flat count was 4, and window 2's notification counts also fell while hidden (not explained here). Not shown: the conditions window 2 may have had and these runs did not (see Limits).
- **For #1867 (INFERENCE from these reps):** in the tested states the page is alive and applies the reply, so native reply ownership is not needed to make a hidden reply appear; it matters only for a page that is not running (process killed, WebView frozen), which these runs did not reach. The known limit in #1867 can stay as stated; it is not shown to depend on the notifications setting.

## Design from source (before the runs)

Static trace by an investigator (`%TEMP%\risu-b715\devphone2d\design-trace.md`, scratch; claims below checked by the runs unless marked):

- Keep-alive start is driven by the in-flight registry (`src/ts/android/keepAliveService.ts`), not by the opt-in; the Reply-notifications switch gates only the notice (`armFlags` in `NativeReplyNoticePolicy.kt`, `notifyReply` in `replyNotifications.svelte.ts`). Confirmed by runs: service present in OFF reps.
- The service takes no wake lock for replies; the only `PARTIAL_WAKE_LOCK` in app code is the native import one. Confirmed under the filters used: no risutanium wake-lock line in the power reads (H2 to S2 used narrowed greps; the unfiltered dumps in S1 and S2 are the services dumps), screen off included.
- By source reading only (not exercised on a frozen page), the page does not stop or defer stream chunks on `visibilitychange` hidden; it flushes saves and, at the reply end, holds a `save` token (`hiddenReplySaveGuard.ts`). A separate path (`ownedBody.ts` `observe()`) re-reads the Rust record only on a visible return. Window 2's "applied 4 s after the return" matches that second path, which the runs did not need.
- The page also has frozen-page paths (`shouldBypassFrozenPagePaths` in `tauriByteTransport.ts` wired as `yieldImmediately` in `globalApi.svelte.ts`, and the page-hidden count reading in `keepAliveService.ts`); none defers chunks, and none was exercised here.
- No JS getter reads the keep-alive state; it is read from `dumpsys activity services io.github.yor42.risutanium` and the `KeepAliveService` logcat tag.

## Rows and method

Phone 2 (SM-N960N, Android 10, serial `2ac80128013f7ece`) under `note9` lease `dp2d-n9b`, ports 6315 (mock) and 6316 (DevTools forward). Build: the window-2 APK (sha256 `f732a2cb...5676a`, source `8ca3aeb8b`), reused because `git diff 8ca3aeb8b origin/main` showed no change in the Android native files, `src/ts/android`, `src/ts/nativeReply`, `saveOnHide.ts`, `chatOnScreen.svelte.ts` or `hiddenReplySaveGuard.ts` at origin/main `80705f6b2`; no `android-build` lease taken. Reset helper `start` (installed the pinned APK, readback ok) and `end` (`pm clear`, baseline `equal`, released clean, `needsReset false`). Wi-Fi off at the start of every rep and at the end. Fold 7, Tab S9 and phone 1 not touched. (The controller first granted phone 1; it was released unused and the maintainer chose to wait for phone 2, which `restorepmclear` (#2050) was holding.)

Synthetic scene `c664-scene.bin` (six characters, Model URL changed by hand from 6271 to 6315 in Settings > Chat Bot, as in run C1b; #2041). Mock `Agents/Tools/device/mock-openai.mjs --delay-ms 3000 --chunk-delay-ms 1000`: the stream ends about 17 s after the send. Response Streaming ON throughout. Each rep: set the arm (DOM checkbox plus screenshot readback), `logcat -c`, send, hide within about 0.7 s, sample CDP (`visibilityState`, marker count) at +8, +20, +30, +45 s, keep-alive reads at +8 s and +30 s, read logcat at +45 s, return (`KEYCODE_WAKEUP` first for screen off, then `am start`), sample at +1, +4, +8 s, screenshot read. Four dispatches (`device-tester`, one per run), five reps each:

| Run | Hide | Arm order | Raw result |
|---|---|---|---|
| H1 | HOME | OFF, ON, OFF, ON, OFF | `Agents/Findings-2026-12-14-devphone2d-runH1-raw.md` |
| H2 | HOME | ON, OFF, ON, OFF, ON | `Agents/Findings-2026-12-14-devphone2d-runH2-raw.md` |
| S1 | screen off | ON, OFF, ON, OFF, ON (one INVALID first attempt, see disclosures) | `Agents/Findings-2026-12-14-devphone2d-runS1-raw.md` |
| S2 | screen off | OFF, ON, OFF, ON, OFF | `Agents/Findings-2026-12-14-devphone2d-runS2-raw.md` |

Arm order over the whole window (device time): H1 14:39 to 14:46, H2 14:49 to 14:56, S1 15:02 to 15:10, S2 15:13 to 15:21, so any state carry-over (standby bucket, doze, battery saver) can be read across 42 minutes. Arms alternate within each run and the starting arm alternates between runs, so each arm has 5 reps in HOME and 5 in screen off and no arm is always first or last in a run.

## Results

| Measure | OFF (10 reps) | ON (10 reps) |
|---|---|---|
| `Page notice savePending` logged while hidden or screen off (the page handled the reply end) | 10 of 10 | 10 of 10 |
| Streamed text present in the page at the last hidden sample (marker count rose) | 10 of 10 | 9 of 10 (S1 rep 1: no rise, reply on screen once after the return) |
| CDP answered at every hidden sample (`visibilityState` hidden) | yes (all 4 samples, all reps) | yes |
| `Reply notice posted natively` logcat line | 0 | 10 |
| `KeepAliveService` `Start accepted` ... `Instance gone` | 10 of 10 reps, service ends about 10 s after `savePending` | 10 of 10 |
| `isForeground=true foregroundId=7421`, channel `keepalive` at +8 s and +30 s | yes | yes |
| Mock chat requests per send | 1 | 1 |
| Reply on screen exactly once after the return (screenshot read) | 10 of 10 | 10 of 10 |
| RendererLoss, RendererStall, ReplyNotifier, KeepAliveBridge "refused" lines | none | none |

Keep-alive and power state per rep, identical across arms: before the send no `KeepAliveService` record (only the WebView sandbox service); `mWakefulness` Awake (HOME) or Dozing at +8 s and +30 s (screen off); no risutanium wake lock; `deviceidle` mState and mLightState ACTIVE; `am get-standby-bucket` 10 (active); battery 100 percent, about 30.2 C. `foregroundServiceType` did not appear in the dump lines the runs kept (S1 and S2 searched the unfiltered dump: no such line); the service type is therefore from source only (dataSync, `KeepAliveService.kt`), not read from the device.

Reply-end timing: `savePending` was logged about 20 to 24 s after the hide (Start accepted to savePending 21.3 to 24.5 s; the mock stream ends about 17 s after the send by its setting), i.e. at the stream end plus the save, while hidden or screen off, in all 20 reps.

## What the app does in each state (tested)

| State | Page | Foreground service | Native notice | Reply |
|---|---|---|---|---|
| Hidden by HOME, notifications OFF | runs, applies chunks, saves at the end | up from send to about 10 s after the end | none | applied while hidden |
| Hidden by HOME, notifications ON | same | same | posted natively at the end | applied while hidden, notice once |
| Screen off (Dozing), notifications OFF | same; CDP answers | same | none | applied while screen off |
| Screen off, notifications ON | same | same | posted natively | applied while screen off, notice once |

## Limits and open items

- Hidden duration was 45 s. Longer hides (minutes), deep Doze, battery saver, a restricted standby bucket and a WebView renderer freeze were not tried; the phone was at 100 percent charge with `deviceidle` ACTIVE, so no Doze deferral could occur. A frozen page, if it happens under those states, would show as "not applied until the return" (the `observe()` path), the window-2 symptom. These runs neither show nor rule that out.
- The marker count is unreliable as an applied signal (rendered-message window); the logcat `savePending` line and the screenshot after the return are the signals used for the verdict. Window 2's "marker 4 to 4" should be read with that caveat.
- Same build as window 2; no source difference in the relevant files, so a build difference does not explain window 2.
- The notification shade was never opened and no notification text was read; whether the native notice shows and opens correctly is not covered here (that is #1867/#296 territory).
- Not covered: Rust-side `streamed_fetch` record behaviour while hidden (not traced in source), and the Fold 7 (never touched).

## Disclosures

- The controller granted phone 1 first; it was released unused (`lease-release`, no row run) because phone 1 belongs to `netscan`; the maintainer chose to wait for phone 2.
- S1 had one INVALID first attempt of rep 1 (the mock had died with its PowerShell job, the send failed with a connection error dialog, 0 requests); it was repeated once and the files are kept as `INVALID-attempt1-*` in the run folder (scratch). The failed attempt left one extra user message in the chat.
- H1 used `adb push` of the fixture once (accepted by the guard, not in the brief's list) and a first DevTools forward to the wrong pid (the WebView sandbox process), redone; one off-viewport CDP tap on the onboarding page had no effect.
- No guard refusal (exit 89 to 99) in any run; no notification text read; Wi-Fi off throughout; scratch artifacts (screenshots, mock logs, helper scripts, per-rep logcat text) stay in `%TEMP%\risu-devphone2d\run{H1,H2,S1,S2}` and are not durable.
