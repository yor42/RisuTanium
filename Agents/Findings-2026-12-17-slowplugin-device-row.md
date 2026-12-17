# Findings 2026-12-17: #2139 Note 9 row, slow-plugin warning after returning from the background

Branch `claude/slowrow` from `origin/main` `860e8d30f` (contains the merged fix, PR #2140, merge commit `860e8d30f`, head `3514cccb1`). Docs only; refs #2139, which stays open. MC block 12430 to 12439: MC-12430 and MC-12431 used (`Agents/mc/2139b.md`).

**Verdict: in this setup the fix of #2140 did not remove the warning on a Note 9.** On the fixed build and on the pre-fix build alike, every one of the 3 backgrounded reps showed one slow-plugin toast for an idle synthetic plugin about 5 s after the return. The control (a plugin that busy-loops about 5.5 s, foreground) warns, as intended. The acceptance row of #2139 is therefore not met. Both builds ran on one phone, n = 3 each, debug builds, 5-minute background by the HOME key. The plugin sets differed: the fixed reps had only `SlowRowIdle` installed; the pre-fix run had `SlowRowIdle` and `SlowRowBusy` installed (a `SlowRowBusy` toast also appeared in pre-fix rep 2, not counted).

## Method

| Item | Value |
|---|---|
| Phone | Note 9 phone 1 (`29f3cde9193f7ece`), lease request `slowrow-phone-3592`, Wi-Fi off (`net-status` `wifi_enabled=off associated=no` at the start, before every launch, halfway through every wait and at the end), no `adb reverse` ever created, CDP forward on own port 6270 only |
| Fixed build | debug APK of `3514cccb1003a8523f4416d8c982a29530653143`, sha256 `b4c1fe2614340b511a7c866744b31e92e610e5d4c76d4c064a2ac6d17505cb40`, built with `build-apk.ps1 -Kind debug` under the `android-build` lease; the worktree's `git diff --ignore-cr-at-eol` was empty (only the generated `AndroidManifest.xml` and `gradlew` showed line-ending changes; the gitignored generated Android files and the `proguard-tauri.pro` were copied from the main checkout, no source was copied) |
| Pre-fix build | debug APK of PR base `075ba2e542b7b427d24fc2cf41a7e3adf0413dbb`: the two watchdog files restored from the base in the same worktree, then restored to the head. sha256 `4d0ad86efbbbca4d4ef516b5ce4a6b27bee282381bd8db516798804d612e0fb4`; the guard's `sha256sum` on the device `base.apk` was run (exit 0) and its output matched at the time, but the output was not retained, so the device-side match is not evidenced; the host hash is the pin (the `install -r` of exactly this file succeeded) |
| Data | synthetic: a fresh install, onboarding skipped, no keys, no network; two synthetic V3 plugins imported through the guard `file-chooser` verb |
| Plugins | `slowrow-idle.js` (`//@name SlowRowIdle`, `//@api 3.0`, one `Risuai.log`) and `slowrow-busy.js` (the same header, `//@name SlowRowBusy`; 8 s after load it busy-loops 5.5 s once) |
| Reading | a CDP `Runtime.evaluate` `MutationObserver` on `document.body` records every added node whose text names `SlowRowIdle`; an event logger records `visibilitychange`, `resume`, `freeze`, `pageshow` and `pagehide`; screenshots at about +2, +6 and +10 s after return. The app UI was Korean, so the toast was matched by plugin name, not by the English text |
| Background | HOME key, 300 s (294 to 311 s measured), `am start -n .MainActivity` to return; the process id and the page were checked unchanged (no reload) in every rep |

## Results

| Row | Build | n | Result |
|---|---|---|---|
| DV-2139-1 background 5 min, return, no slow-plugin toast | fixed (`3514cccb1`) | 3 | **FAIL 3/3 in this setup**: one warning for `SlowRowIdle` recorded +5183 ms, +5066 ms and +5789 ms (page clock) after the return read; none at the instant of return |
| DV-2139-2 same row on the pre-fix base | pre-fix (`075ba2e54`) | 3 | **bug reproduces 3/3**: one warning +5765, +5021 and +5666 ms after the return read |
| DV-2139-3 control: busy-loop plugin still warns | fixed (`3514cccb1`) | 1 | **PASS (n = 1, foreground)**: one `SlowRowBusy` warning recorded 15 ms after the CDP poll that the loop had blocked returned (+13.8 s after import; the loop end itself was inferred), visible on screen at the same time as an idle-plugin toast, so the idle plugin warned in the same moment (shared thread) |

Event order on every return (fixed build, rep 3; the pre-fix reps show the same sequence): `visibilitychange` hidden, `freeze` 60 s later, then `visibilitychange` visible and `resume` 2 ms apart at the return. No `pageshow` or `pagehide`. So on this WebView the events that call `Heartbeat.resume()` fire (the call itself was not observed), yet the warning still comes one ping interval (5 s) later, not at the return.

Notes on what the numbers do and do not say:

- No difference in presence or timing was observed between the fixed and pre-fix builds in these 6 reps (timing resolution about half a second); other paths and setups are not covered. Pre-fix toast times on the earlier unfixed code were already about +5 s, not at the return; the issue's lead ("the first tick after resume finds an outstanding ping") does not by itself explain a +5 s delay.
- One warning per rep (the DOM shows two nodes added in the same millisecond for one toast: a wrapper and its text). Toast text, verbatim: `플러그인 "SlowRowIdle"이(가) 느리거나 응답하지 않아 앱이 버벅일 수 있어요. 플러그인에서 끌 수 있어요.`
- Screenshots did not always catch the toast (auto-dismissal; the +6 s and +10 s frames in some reps were taken after it left or were covered by an error dialog described below). The recorder log, not a screenshot, is the evidence for each toast time. The screenshot at +12 s of the control shows the `SlowRowBusy` toast and an idle-plugin toast together.
- Not measured: the unfixed behavior on a phone other than phone 1, other background lengths, the release (signed) build, more than one plugin, or whether the warning would also appear with the screen locked for the whole wait (the HOME key was used, not the lock key).

## Hypothesis (from reading the source, not tested on the device)

`factory.ts` runs a guest-side 1 s timer that reports its longest gap as `stallMs` with each pong (the gap is not reset on suspend: it skips only `visibilityState === 'hidden'`). After the return, `resume()` sets `sawHidden`, and the first pong after it clears `sawHidden` again (`sawHidden = hidden`, where `hidden` is the outstanding ping's flag). Precondition: no ping was outstanding when `resume()` ran (an outstanding one is marked hidden, and then the second pong is also discounted through the carried `sawHidden`). The guest's first timer tick after the resume (up to about 1 s later) sees a gap of about the whole paused interval; if that tick runs after the first pong was sent, the interval is reported with the second pong, about 5 s later, when `sawHidden` is false, so the host reads `max(rtt, stallMs)` of about 300 s and reports `slow`. That matches a single warning exactly one ping interval after the return. A follow-up should reproduce this with a fake clock (a guest `stallMs` that arrives with the second pong after a resume) before it is changed. The row did not isolate it.

## Other observations (disclosed)

- Two `install -r` attempts of the fixed APK exited 1 (the second one run by the orchestrator to read the message: `INSTALL_FAILED_UPDATE_INCOMPATIBLE`, signature of the earlier installed build differed). As `live-checks` allows for the Note 9 playground (MC-3874), the lease holder ran `uninstall io.github.yor42.risutanium` and installed its own build; the phone held only synthetic data. The fixed APK was then installed with `install -r` again (data kept) and the reset helper's `start` passed with the APK hash read back. The pre-fix APK installed over the fixed one without a mismatch (same debug key).
- A first import attempt from `/sdcard/Download` failed with `NotReadableError` (cause not examined: permission or file content). The same files were pushed to the app's own `/sdcard/Android/data/io.github.yor42.risutanium/files/` instead (a path the guard's `file-chooser` accepts), imported from there. Not a product finding.
- Three guard `exit 2` calls came from a runner's own shell quoting (no device effect). The guard `file-chooser` refused a non-ASCII selector (exit 2, nothing sent), so the Add-plugin button was selected by an ASCII structural selector (`div.text-textcolor2.mt-2.flex.gap-2 > button:first-child`, one match).
- A CSP error dialog ("Evaluating a string as JavaScript violates ... 'unsafe-eval'") appeared right after the runner called `globalThis.__debugV3Plugin(...)` over CDP, twice. It probably comes from that debug helper's `eval` and not from the plugins (not isolated); the pre-fix run did not call it and showed no dialog.
- A foreground idle-plugin warning also appeared while a runner navigated the settings pages and while the busy plugin ran (same thread), i.e. a genuine shared-thread stall.
- The `file-chooser` state file counted one error (the `/sdcard/Download` attempt).
- At the end the helper `end` ran `pm clear`, took the end census (equal to the baseline) and released the phone clean. Stray input: none beyond the HOME key presses and DOM clicks over CDP. No reverse was created.

## Evidence (scratch, `%TEMP%\slowrow\`, not in the repository)

Run results `runA\result-A1b.md` (the stopped import attempt), `runA\result-A1c.md`, `runA\result-A2.md`, `runB\result-B.md`; guard logs `runA\adb-commands.log` and `runB\adb-commands.log`; reset evidence `runA\reset-start-evidence.md`, `runA\reset-end-evidence.md`; build results `fixed\result.json`, `pre\result.json`; screenshots next to the results. The synthetic plugin sources are `plugins\slowrow-idle.js` and `plugins\slowrow-busy.js`.

## Device rows (MC-2713)

```
Row ID:            DV-2139-1
Gating:            gates close of #2139 (issue stays open)
Platform:          Note 9 phone 1
Why this platform: Android WebView pause as a whole; background and return
Build:             3514cccb1003a8523f4416d8c982a29530653143, debug, apk sha256 b4c1fe26...cb40
Profile and data:  fresh install, synthetic plugin SlowRowIdle; pm clear run at the end
Steps:             import plugin; HOME; 300 s; am start; read toast recorder 30 s
Expected:          no slow-plugin toast after the return
Pass/fail exit:    FAIL (3 of 3 reps warn at about +5 s)
Evidence:          this file, runA\result-A1c.md, runA\result-A2.md

Row ID:            DV-2139-2
Gating:            non-gating (reproduction on the base)
Platform:          Note 9 phone 1
Build:             075ba2e542b7b427d24fc2cf41a7e3adf0413dbb, debug, apk sha256 4d0ad86e...0fb4
Steps/Expected:    as DV-2139-1; expected: the bug reproduces
Pass/fail exit:    REPRODUCES (3 of 3 reps warn at about +5 s)
Evidence:          this file, runB\result-B.md

Row ID:            DV-2139-3
Gating:            non-gating (control)
Platform:          Note 9 phone 1
Build:             3514cccb1003a8523f4416d8c982a29530653143, debug
Steps:             import SlowRowBusy (busy-loops 5.5 s once, 8 s after load), stay in the foreground
Expected:          the busy plugin still warns
Pass/fail exit:    PASS (n = 1)
Evidence:          this file, runA\result-A2.md
```

## CI

Docs only (`Agents/**`); CI skips it. No CI-covered file imports these files.
