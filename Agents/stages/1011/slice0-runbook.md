# #1011 Slice 0 Note 9 device brief: copy probe rows N5-path, N5-SAF (HAND tap), f (HAND tap) and c

Diagnostic rows for the native copy probe (branch `claude/1011-slice0`, MC-5410 D1; branch-only delivery MC-5430; `dialog:allow-open` on the diag branch only MC-5431). Plans: `%TEMP%\risu-1011\design-plan-2.md` over `design-plan-1.md`; Gate 1 notes `gate1-report-2.md` E3-E6, E9. Rows h and i are out. Nothing here fixes a defect: the rows are diagnostics, and the runner records, lane A judges.

You (the device-runner) record observations only. You never write repository files and never judge PASS or FAIL. Numbers, counts, dumpsys excerpts, timestamps and file names only in the result file: no app text, no settings fields, no secrets, no tokens.

## Placeholders (lane A fills these before dispatch; a brief with an unfilled `{{...}}` is returned unrun)

| Placeholder | Meaning |
|---|---|
| `{{APK_PATH}}` | the pinned diag APK (signed with the persistent test key), absolute path |
| `{{APK_SHA256}}` | its SHA-256 |
| `{{HEAD_SHA}}` | the diag commit the APK was built from |
| `{{DIRTY}}` | `dirty=false` or the recorded status of the build tree |
| `b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae` | SHA-256 of `fixture.bin` on the PC |
| `1610612736` | its size in bytes (default 1536 MiB = 1610612736) |

Run folder `<run>` = `%TEMP%\risu-1011\run-<n>` (absolute, lane A names it). PC fixture folder `<fx>` = `%TEMP%\risu-1011\fixture` holding `fixture.bin` and `fixture.manifest.json` (made by `Agents/Tools/device/diag1011-fixture.mjs`; do not regenerate). Lane A also supplies `<serial>`, `<ports>`, `<request>`, `<token>`, `<controller>`, `<reset-helper>`, `<adbg>` as in `Agents/Tools/device/BRIEF-TEMPLATE.md`; this brief is to be pasted into that template (its sections 1 to 9 apply unchanged: guard forms, no chained commands, census, lease handling, output contract).

## Rules

- ONE phone, ONE lease, ONE device-runner subagent per run (a run is the rows lane A lists in the dispatch). Note 9 only (Fold 7 never, Tab S9 never). Identify the phone by MODEL through the lease helper, never by an unidentified serial. Record the model, the lease id and the WebView version (CDP `Browser.getVersion`).
- **Lease rule: a device-runner never releases, stops or renews the lease beyond what BRIEF-TEMPLATE section 7 lists (renew before steps, helper `end` at the very end). It never calls `lease-release` and never starts a second lease. If a step needs another lease action, stop and hand back.** The device session releases the lease once after the end `net-status` reading.
- Wi-Fi off is the network block (MC-5242; synthetic data). `net-status` at start and end, each recorded. The app makes no network use in these rows; the diag page needs only the own reversed CDP port.
- Note 9 is a playground: agents run tap and screenshot rows. A real finger is needed only at the steps marked **HAND** (the native SAF picker, and the variant-U unplug). At a HAND step stop, report "waiting for the maintainer" in the hand-back text, and continue only when lane A relays the maintainer's tap. adb input to the picker is not used: do not work around it (the guard's `file-chooser` verb and a CDP intercept both yield a page `File`, not a native content URI, MC-5414).
- Never hand-edit app state to repair a bad run; stop and report. Never open Settings, Accounts, Wi-Fi, Developer options, the lock screen, a call or a message UI. If a keyguard appears on wake, stop and report (do not enter anything).
- Exit 89 from the guard: stop that line of work, never retry a variant. A fixture name or path word that trips a danger zone is not renamed by you: stop and report.
- The probe's own paths are fixed: fixture dir = `extCacheDir/risu-1011-fixture`, sample dir = `extCacheDir/risu-1011`, with `extCacheDir` = `/storage/emulated/0/Android/data/io.github.yor42.risutanium/cache` (read it back from `diag1011_prepare`, do not assume it).

## Build and fixture

| Name | Value |
|---|---|
| APK | `{{APK_PATH}}`, SHA-256 `{{APK_SHA256}}`, built from `{{HEAD_SHA}}`, `{{DIRTY}}`. Release build, test-key signed. |
| Fixture | `<fx>\fixture.bin`, SHA-256 `b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae`, `1610612736` bytes; `<fx>\fixture.manifest.json` holds `{size, seed, fileSha256, ranges:[{offset,len,sha256}]}` (about 1 GiB of ranges per loop). Synthetic. |

The device needs about 3 GiB free on `/data` (the loop scratch of about 1 GiB plus the 512 MiB margin) and the fixture size in the external cache dir. Read `freeBytes` from `diag1011_prepare`; if it is below 3.2 GiB, stop and report (do not free space yourself).

## Set-up common to every run

1. Lease, helper `start`, `net-status` (BRIEF-TEMPLATE sections 1, 7, 8). Record the start `dumpsys battery` line `level` and `AC powered` / `USB powered` (`shell dumpsys battery`).
2. Install: `install -r {{APK_PATH}}`, then `node <adbg> apk-readback --serial <serial> --log <run>\adb-commands.log --expect-sha256 {{APK_SHA256}}` must print `match=yes`. (A signer mismatch is BRIEF-TEMPLATE section 5, MC-3874.) First run only, or when lane A says so: `shell pm clear io.github.yor42.risutanium`. Launch: `shell am start -n io.github.yor42.risutanium/.MainActivity`. Wait until the page is up.
3. CDP: `forward --no-rebind tcp:<p> localabstract:webview_devtools_remote_<pid>` (pid from `shell pidof io.github.yor42.risutanium`; record the pid as `pid0`), one own port. `<cdp>` below means `node C:\Projects\RisuAI\Agents\Tools\device\cdp.mjs <p> --timeout <ms>`; it prints the JSON value and exits 2/3/4 on trouble. Write each CDP expression to a file in `<run>` and use `-f` (the expressions below with long literals), or `-e` for short ones. Prefix of every probe expression: `const inv=window.__TAURI_INTERNALS__.invoke;`.
4. A2 smoke (record only): `-e "typeof window.__risuDiag1011.arm"` expects `function`; `-e "window.__risuDiag1011.state()"`; then
   `(async()=>JSON.stringify(await window.__TAURI_INTERNALS__.invoke('diag1011_prepare')))()` (pass `awaitPromise`; `cdp.mjs` already sets it). Record `dataDir`, `dataDirCanonical`, `extCacheDir`, `fixtureDir`, `sampleDir`, `freeBytes`. `fixtureDir` is the device folder named FIXDIR below.
5. Resolved versions are lane A's record (build side); you record the model, `getprop ro.build.version.release` and `getprop ro.build.version.sdk`.

Command shapes and arguments: every Tauri command takes ONE argument object whose key is `args` (a Rust parameter named `args`). Plan-2's literal without the `args` wrapper is wrong; use these forms exactly:

- start (path source): `inv('diag1011_start',{args:{source:{path:FIXDIR+'/fixture.bin'},ranges:RANGES,loops:100000,minSeconds:MINS,runId:RUNID}})`
- start (SAF): `inv('diag1011_start',{args:{source:{uri:URI},ranges:RANGES,loops:100000,minSeconds:MINS,runId:RUNID}})`
- status: `inv('diag1011_status',{args:{sinceLoop:0}})` (pages up to 200 loop stats; use `{args:{sinceLoop:N}}` for later pages)
- samples: `inv('diag1011_samples',{args:{sinceSeq:0}})` (up to 600 per read)
- cancel: `inv('diag1011_cancel')`; cleanup: `inv('diag1011_cleanup',{args:{}})` (all) or `{args:{runId:RUNID}}`
- arm: `window.__risuDiag1011.arm('none'|'fgs'|'fgs-wakelock'|'wakelock')` returns true, false for an unknown name; `window.__risuDiag1011.state()` returns the JSON string `{arm,wakeLockHeld,fgsRequested}`. `fgsRequested` is NOT liveness: only `shell dumpsys activity services io.github.yor42.risutanium` proves `KeepAliveService` is alive.

`RANGES` is the manifest's `ranges` array pasted as a JSON literal (you read `<fx>\fixture.manifest.json` on the PC and generate the expression file; the sha256 fields are accepted and unused unless `verifyLast` is set). `MINS` is set per row below (E3): the job must still run when the measured window closes, so `minSeconds` = planned visible time + hidden window + 120 s, at least 600 (cap 1800). `loops:100000` only means the job ends by `minSeconds`. Record the job's end time relative to the window end.

Status read after wake or when the job ended: copy these keys: `state, error, loop, loopsDone, rangesDone, files, bytes, copyMs, lastProgressWallMs, elapsedWallMs, elapsedMonoMs, elapsedBootMs, suspendedMs, loopStats[*].{loop,startWallMs,endWallMs,copyMs,deleteMs,bytes}, verify, passMismatches, busy`.

Device-side adb forms (all through `<adbg>` as BRIEF-TEMPLATE section 2; each is ONE call, no chaining):

- services: `shell dumpsys activity services io.github.yor42.risutanium`
- power: `shell dumpsys power`; doze: `shell dumpsys deviceidle`
- battery: `shell dumpsys battery`, `shell dumpsys battery unplug`, `shell dumpsys battery reset`
- screen off: `shell input keyevent 26`; wake: `shell input keyevent KEYCODE_WAKEUP`; HOME: `shell input keyevent KEYCODE_HOME`
- push: `push <fx>\fixture.bin <FIXDIR>/fixture.bin` and `push <fx>\fixture.manifest.json <FIXDIR>/fixture.manifest.json` (the manifest push is optional; the page never reads it), then `shell sha256sum <FIXDIR>/fixture.bin` must equal `b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae`
- pull the JSONL: `pull <sampleDir>/samples-<RUNID>.jsonl <run>\samples-<RUNID>.jsonl` (a NEW name directly in the run folder). If the pull is refused or the file is unreadable, record that and fall back to the `samples` and `status` pages; the pull itself is INFERRED to work on Android 10 sdcardfs.
- pid: `shell pidof io.github.yor42.risutanium`

## Timeline T (the common visible, hidden, wake sequence; rows N5-path, N5-SAF, f and c all reuse it)

T1 Record `dumpsys activity services` (arm state), `shell dumpsys battery`, `net-status`.
T2 Arm, if the row names one: `arm(NAME)`. For any fgs arm run `dumpsys activity services`: `KeepAliveService` must be present; if not, re-run `arm(NAME)` once; if still absent, record "FGS not held" and stop the row.
T3 Start the job (row's start form, `runId` per row). Record the start reply (`sourceSize, openMs, resolveMs, startedWallMs`) and `pid` again.
T4 Keep the app visible (do not touch it; one `screencap` at start) and poll `status` every 15 s until `loopsDone >= 3` (loop 1 is cold, loops 2 and 3 are the comparable ones). Record each poll's time and `loopsDone`. If `state` is not `running` before that, stop the row and record the state and `error`.
T5 Run `dumpsys power` and `dumpsys deviceidle` and `dumpsys activity services`; record the lines naming `mWakefulness`, `Wake Locks` (our tag `risutanium:diag1011` if any), the deviceidle `mState` and `mLightState`. This is the "hide time" read: an fgs arm counts only if `KeepAliveService` is present here; a `none` arm counts only if it is ABSENT here (E5: a page fetch can start or stop the service on its own).
T6 `shell input keyevent KEYCODE_HOME`, then `shell input keyevent 26`. Record the wall time (PC clock, ms). From here no CDP and no other adb call except those listed, for the window length of the row (at least 180 s; row f at least 120 s after the reload; variant U at least 240 s).
T7 Wake: `shell input keyevent KEYCODE_WAKEUP`. Record the wall time. Immediately run `dumpsys activity services`, `dumpsys power`, `dumpsys deviceidle`, `pidof` (compare with `pid0`). An fgs arm whose `KeepAliveService` is absent here makes the run INVALID (FGS lost): record it, repeat the run ONCE from T2; if the repeat is also INVALID, record the row (or that arm) as "FGS not held" and continue with the next row. A `none` arm with `KeepAliveService` present at T5 or T7 is INVALID the same way.
T8 Re-forward CDP if the page was recreated (new pid or `cdp.mjs` exit 2/4; `forward --list` shows the forwards; record the new pid). Read `status {sinceLoop:0}` fully (page through loops), `samples` pages from `sinceSeq:0`, and pull the JSONL. The job may still be running: record `state`; do not cancel before the reads. Then `cancel` the job and read `status` once more to record the end state; wait until `busy:false`.
T9 Record per run, from the reads: the `loopStats` list; the largest gap between consecutive `lastProgressWallMs` values in the JSONL samples (or `status`) while hidden; `suspendedMs`; pid before and after; `deleteMs` per loop; the hidden window `[t6, t7]` and the job end time relative to it. **Phase rates come only from the `copyMs` and `bytes` of loops lying wholly inside the phase window by `startWallMs`/`endWallMs` (device wall clock; record the PC-to-device offset by reading `date +%s%3N` on the device through `shell date +%s%3N` at T1 and T7); loop 1 is reported apart; wall windows are not used for rates.** Compute nothing beyond that; lane A judges.

Diagnostic pass definition (recorded for lane A, not judged by you): the job reaches `done`/keeps running to the window end with no `lastProgressWallMs` gap over 10 s while hidden.

## Rows

### DV-1011-N5P: N5-path, no picker (A3), one run

`runId` `n5-path-1`, arm `fgs`, `MINS` 600.
1. Set-up 1 to 4. Push the fixture and manifest to FIXDIR; verify the sha256.
2. Timeline T with arm `fgs`, hidden window at least 180 s.
3. Result: T9 record.

### DV-1011-N5S: N5-SAF (A4), only after lane A says N5P passed; HAND tap

Fixture on `/sdcard/Download/risu1011-fixture.bin` (name chosen to avoid danger words; do not rename it).
1. Delete the path copy to free space: `shell rm -f <FIXDIR>/fixture.bin` (one file; `rm -f` takes one file directly in `/sdcard/Download` or `/data/local/tmp` under the guard, so if the guard refuses a path in the Android folder with 97, use `shell 'rm -f <FIXDIR>/fixture.bin'` once; if still refused, stop and report and lane A deletes it another way). Then `push <fx>\fixture.bin /sdcard/Download/risu1011-fixture.bin`; `shell sha256sum /sdcard/Download/risu1011-fixture.bin` must equal `b1afca4eabeaf3daaa3ed69abd6e3299a86b855948066692342a20a95220c2ae`.
2. Media scan (F8; API 29 listing): try `shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/risu1011-fixture.bin`. Record the output. If adbg refuses it (exit 89 or 97), do not retry a variant; the maintainer browses Internal storage > Download by hand in the picker.
3. Open the picker: `(async()=>JSON.stringify(await window.__TAURI_INTERNALS__.invoke('plugin:dialog|open',{options:{}})))()` through `<cdp>` with a LONG `--timeout` (for example 300000): the call stays pending until the maintainer taps. Run it in the background. **HAND: report "waiting for the maintainer to tap risu1011-fixture.bin in the picker" and wait.** Never tap the picker yourself.
4. After the tap, the reply is the chosen content URI (a `content://...` string, or an object holding it; record its shape, and redact nothing: it is synthetic). If it is null (cancelled), record it and stop the row.
5. Start with `{source:{uri:URI}}`, runId `n5-saf-1`, arm `fgs`, `MINS` 600, then Timeline T (hidden window at least 180 s).
6. Result: T9 record plus the start reply's `openMs` (the UI-thread hop).

### DV-1011-F: f, page reload under the job (A5), HAND tap

Runs as N5S, with runId `f-1`, `MINS` 900, then after `loopsDone >= 3` (T4) and BEFORE T5:
1. Record `status` (counters `loop, rangesDone, files, bytes`), pid, `dumpsys activity services`.
2. `Page.reload` through CDP. `cdp.mjs` sends only `Runtime.evaluate`: use `-e "location.reload()"` (record that it is a page reload via the page, not the CDP `Page.reload` method; both end the page document). Re-attach after the reload (exit 2/4 until the page is back; re-forward only if the pid changed).
3. Boot marker (E6): poll through CDP `typeof window.__risuTaniumKeepAliveStop === 'function'` until true (up to 60 s). When true the page's boot-time stop has been sent. Then poll `dumpsys activity services` every 2 s, up to 30 s, until `KeepAliveService` is absent (the boot stop took effect). If it is never absent, record "boot stop not observed".
4. **Re-arm (F1):** `arm('fgs')` (idempotent; it always re-launches the service). Then `dumpsys activity services` must show `KeepAliveService`, and again 10 s later. Record both. `window.__risuDiag1011` must be a function on the new page; if it is not, record it and stop the row.
5. `status` shows the SAME `runId` `running` with counters above the step-1 read. Record the diff.
6. Then T5 to T9 with the hidden window at least 120 s. Samples must show progress continuing across the reload; record the largest gap around the reload in the JSONL.
Page-boot stop rule: every page start with nothing in flight stops the service whoever launched it; the INVALID rule in T7 covers a stop that lands late.

### DV-1011-C: c, arms `none`, `fgs`, `fgs-wakelock` (A6); `wakelock` optional

Source: the path fixture (restore it to FIXDIR if N5S removed it: `push` again and verify the sha256), no picker. One run per arm, same Timeline T, same power condition for every arm:
- Before each arm's run: `shell dumpsys battery unplug`; record `shell dumpsys battery`. After the run (after T9): `shell dumpsys battery reset`; record it. Both recorded for every arm. (This only changes what the battery service reports; it does not touch kernel wakeup sources, so USB may still hold the CPU awake.)
- runIds `c-none-1`, `c-fgs-1`, `c-fgswl-1`, `c-wl-1`; `MINS` 600; hidden window at least 180 s.
- Arm order: `none`, `fgs`, `fgs-wakelock`. Between arms: `cancel`, wait for `busy:false`, `arm('none')`, `diag1011_cleanup({args:{}})`, and let the screen sit idle 30 s. If the page was recreated at any time, apply the F1 re-arm rule (reload steps 3 and 4 of row f) before the next start.
- `none` arm: after `arm('none')` run `dumpsys activity services`; `KeepAliveService` must be absent at T5 and T7, else INVALID (T7 rule).
- Page `freeze` time (stage 0 probe) is NOT read in this brief; record only what the status reads show.

**Per-arm inconclusive rule (F5, in force for every interpretation lane A makes; you record the inputs):** if the `none` arm shows `suspendedMs` below 1000 ms over its screen-off window, the CPU-suspend half of row c is NOT EXERCISED: report it as INCONCLUSIVE (not "no effect"), and no arm's suspend figure is interpreted. Arms are compared only within one power condition and one U handling. If no maintainer is available, c is page-edge only (progress gaps, rates, pid), recorded as such.

**Variant U (remedy for NOT EXERCISED; run for `none` and `fgs-wakelock`, and `fgs` if time allows; the `fgs` control is needed to attribute a difference to the wake lock: without an `fgs` U run, lane A reports U as FGS-plus-wake-lock versus none, never as the wake lock's effect relative to the fgs arm, E4).**
1. You arm, start (`runId` `cu-<arm>-1`, `MINS` 900, hidden window planned at least 300 s so the job outlasts the unplug), reach `loopsDone >= 3`, do T5, then T6 (HOME, screen off). Run `dumpsys battery unplug` BEFORE T6 as above.
2. **HAND: the device session asks the maintainer (AskUserQuestion) to unplug the USB cable, wait at least 240 s, and replug.** You report "waiting for the maintainer to unplug" in your hand-back text and stop; lane A relays the answer and your session resumes. During the unplug there is no adb and no CDP; the job and the JSONL record on their own. If the screen lights on unplug or replug (many Samsung builds do this, E9), the maintainer presses power once to turn it off again and tells lane A; you record whether it lit.
3. After the replug: you re-forward CDP (the forward is lost with the cable; use the same own port, `forward --no-rebind`; record the pid), then T7 (wake), T8 and T9. Use the unplug interval from the PC clock times the maintainer reports plus the device-side `elapsedBootMs`/`suspendedMs` reads.
4. Arms compare only within the same U handling (same screen-lit-on-unplug outcome class).

## Re-arm after a reload (F1), the rule in one place

A page start (a `Page.reload`, a recreation, a crash recovery) stops the keep-alive service when nothing is in flight. After ANY page recreation in a run: wait for `typeof window.__risuTaniumKeepAliveStop === 'function'`, confirm absence by dumpsys (up to 30 s), then `arm(NAME)` again, then dumpsys present plus 10 s. `window.__risuDiag1011.state()` after a recreation reports the process-wide arm, but `fgsRequested` is not liveness.

## Cleanup (A7)

At the end of every run (also after a failure):
1. `cancel` if a job runs, wait for `busy:false`; `diag1011_cleanup({args:{}})` (record the reply); `arm('none')`; `state()` must show `wakeLockHeld:false`.
2. `shell dumpsys battery reset` (record).
3. Remove pushed fixtures by exact name: `shell rm -f /sdcard/Download/risu1011-fixture.bin` and the path copy `shell rm -f <FIXDIR>/fixture.bin` and `.../fixture.manifest.json` (one file per call; if a path in the Android folder is refused by the guard, record it and leave it for lane A). Then `shell ls <that path>` must fail.
4. The stock-APK reinstall of live-checks stays with lane A unless the dispatch lists it.
5. `reverse --list`, `forward --list`: remove every own port you created (`forward --remove tcp:<p>`), record the lists; `net-status` at the end; BRIEF-TEMPLATE section 7 helper `end`. The lease release stays with the device session.

## Result file

`%TEMP%\risu-1011\findings-slice0.md` is the name lane A assigned. If the environment refuses a write to a `findings*` name, write `%TEMP%\risu-1011\slice0-result.md` instead and say so on hand-back line 3. Per row: what was done, the exact command or expression, its output or exit status, and the observation, kept apart from any interpretation; the T9 record; screenshots by file name; the per-arm validity (VALID, INVALID with the reason, repeated once); any deviation from this brief with its reason; which rows ran and which did not. No PASS or FAIL. Hand back exactly three lines (BRIEF-TEMPLATE section 9).
