# #1726 stage F device scripts (scratch, host side)

Rows of plan-r2.md "Device rows" (DV-f1..DV-f5), Gate 1 r2 item 7 and Gate 2 r1 open items. Note 9 only (the driver reads `ro.product.model`), one lease, synthetic data only.
Pattern of the #1709 S5 harness (`..\..\..\risu-b715\r1709\device\scripts`, never edited). The shared helpers are copies, unchanged:
`common.ps1`, `pattern.js`, `sha256.js`, `frame.js`, `prelude.js`, `preludeb.js`, `preludes3.js`, `preludes5.js`, `cdp-drive.mjs`, `restore-inpage.mjs`,
`inpage-lib.mjs`, `expect.mjs`, `ready.js`, `ready-nm.js`, `reload.js`, `on-body.js`, `s5-after-body.js`, `s5-welcome-skip-body.js`, `verdict-s5.mjs`.
New: `run-f.ps1`, `mk-f.mjs`, `preludef.js`, `f-*-body.js`, `cdp-fcap.mjs`, `cdp-lifecycle.mjs`, `verdict-f.mjs`, `selftest-f.mjs`, this file.
`common.ps1` points `$script:Scripts` at the r1709 folder; `run-f.ps1` resets it to its own folder after dot-sourcing (the copy itself is untouched).

Keys of every write: `modeldata/risu-1726-f-<RunTag>-<row>-<suffix>`; files are read back with `read_range` and a streaming sha256 in the page, compared with the host's
`expect.mjs` sha256 of the same pattern stream. Present keys are removed at the end of the read-back (best effort).

## Driver

`pwsh -NoProfile -File run-f.ps1 -Run <abs dir> -Build rs|pr -LeaseReq <req> -TokenFile <file> -Serial <serial> -Port <port> [-Rows f1,f2,f3,f4a,f4b,f4c,f5] [options]`

Default rows: `rs` = f1,f2,f3,f4a,f4b,f4c,f5 ; `pr` = f1 (a row of the other build is refused). Options: `-LibPath <libalib.so of this build>` (runs
`Agents\Tools\device\release-absence.mjs --expect measure` on rs, `--expect release` on pr; `-AbsenceTool` overrides the script path), `-F1Sizes 8,16,64` (MiB),
`-F3Mib 64 -F3SleepSec 20 -F3Freeze`, `-F5Mib 64`, `-PreFix` (f2 on the S5 RS APK), `-FixturePath <small synthetic .bin>` (f1 on pr),
`-ChunkMiB 3 -NavWaitSec 120 -TriggerWaitSec 90 -UiWaitSec 900` (in-page restore), `-Hits 'f4a=2,f4b=2,f4c=2'`, `-MaxRowMinutes 20`, `-RunTag`.

Outputs in `-Run`: `<row>-verdict.json`, `f-summary.json` (per row PASS, FAIL, NOT RUN, INCOMPLETE, INVALID RUN), the raw run/post/drive/state/final JSON, `guard-calls.log`,
`adb-commands.log`, `run.log`, `gen\` (built CDP expressions). A FAIL stops the run (later rows are written as NOT RUN, artefacts kept). Run `node selftest-f.mjs` first: `SELFTEST-F OK`.

## Row -> files -> invocation -> expected time (estimates, nothing measured; thermal waits excluded)

| Row | Build | Page bodies and tools | Host verdict | Invocation | Time |
|---|---|---|---|---|---|
| DV-f1 rs | rs | `f-prod-body.js`, `f-post-body.js` | `--kind f1rs` | `-Rows f1 -LibPath <rs libalib.so>` | about 8 min (8+16+64 MiB write, force-stop, restart, read-back) |
| DV-f1 pr | pr | `cdp-fcap.mjs` (new-document script), `restore-inpage.mjs`, `s5-welcome-skip-body.js`, `s5-after-body.js` | `verdict-s5.mjs --kind pickunits`, `--kind f1pr` | `-Build pr -Rows f1 -FixturePath <bin> -LibPath <pr libalib.so>` | about 6-15 min (as DV-s5u) |
| DV-f2 | rs | `f-bench-body.js` | `--kind f2` | `-Rows f2` (`-PreFix` on the S5 RS APK) | about 2 min |
| DV-f3 | rs | `f-sleep-start-body.js`, `f-sleep-poll-body.js`, `f-sleep-final-body.js`, `f-post-body.js`, optional `cdp-lifecycle.mjs` | `--kind f3` | `-Rows f3 [-F3Mib 64] [-F3SleepSec 20] [-F3Freeze]` | about 5 min (about 9 with `-F3Freeze`) |
| DV-f4a | rs | `f-wait-body.js`, `f-post-body.js`, `cdp-drive.mjs` (`waiters 1=kill`) | `--kind f4 --row a` | `-Rows f4a` | about 6 min (2 hits, up to 5 tries, about 2 min each) |
| DV-f4b | rs | `f-wait-body.js` (`waiters 1=reload`), `f-state-body.js`, `f-post-body.js` | `--kind f4 --row b` | `-Rows f4b` | about 6 min |
| DV-f4c | rs | `f-wait-body.js` (frame 2 s later, `commit answered=kill`), `f-post-body.js` | `--kind f4 --row c` | `-Rows f4c` | about 6 min |
| DV-f5 | rs | `f-hold-body.js`, `f-post-body.js` | `--kind f5` | `-Rows f5 [-F5Mib 64]` | about 6 min (up to 3 attempts after an INVALID RUN) |

One lease runs both builds: install the RS APK, run `-Build rs`, then install the PR APK and run `-Build pr -Rows f1`.

## What each row checks

- **DV-f1 rs** (binding): `writeProduction` of 8, 16 and 64 MiB on a visible page with the probe `on` (rAF sampler on, observer counting frames). The files are then read back after
  `am force-stop` and a restart: byte-exact (size and sha256) is binding, a present key that is not exact (or a written key missing) is FAIL. A hidden page, a write with no
  frame or a failed write is INCOMPLETE. `release-absence` must be supplied (`-LibPath`); without it the verdict is INCOMPLETE and says so, never PASS. Reported, not judged:
  `waited` and `waitTimeouts` deltas of `measure_stage_status` (the waited share N3; when the total is 0 the verdict says the production branch rests on Gate 2 plus DV-f2),
  wall and rAF max gap per size.
- **DV-f1 pr**: the DV-s5u restore of a small synthetic backup through `restore-inpage.mjs` with `cdp-fcap.mjs` capturing frames, acks and the commit invokes. Binding:
  the store2 units of frames acked 0 (and committed when the invoke wrap worked) read back exact after a force-stop and restart; no store2 frame is NOT RUN with the O-1 reason.
  Reported: `stage_commit_chunk` invokes seen, how many carried `waitMs`, answered ok. Limit: the small fixture may write no chunked file, so `chunkCommits` can be 0.
- **DV-f2**: `commit(.., waitMs 5000)` is invoked, `stage` follows 520 ms later (500 ms plus 20 ms of margin, so `commitMs` is at least 500 ms by construction). PASS needs: commit ok, stage ok,
  `commitMs >= 500`, file exact in the page, `waiters` 0 after, `waited` +1, `waitTimeouts` +0. Control without `waitMs`: rejects with the missing-stage text in under 500 ms and the key is absent.
  `waiters` mid-wait is recorded (expected 1, informational). Status text says DESIGNED, NOT DEMONSTRATED. `-PreFix` (the S5 RS APK, EBA8DBB4... from 2656e6ecf) instead expects the positive
  commit to reject at once with the missing text and says BASE-OBSERVED (a diagnostic, not a pass). No page budget assertion.
- **DV-f3** (diagnostic only; never acceptance of A1): a long visible write is started (returns at once), `KEYCODE_SLEEP` is sent once two frames were posted, the screen stays off `-F3SleepSec`,
  `KEYCODE_WAKEUP` and `am start` follow, then the recorder is read and the app is force-stopped and restarted. Recorded: visibility changes, `freeze`/`resume` events, wall times of every frame post,
  ack, commit start and commit answer by offset, longest gaps, commits that answered before their frame's ack (offsets listed), latch, stage status. Binding only: data exact after the restart
  (bytes present but not exact is FAIL; a write that failed after the wake with the key absent is recorded, not failed). A write that was finished before the screen-off, or a page that never
  reported hidden, is INCOMPLETE ("landing"). `-F3Freeze` repeats the row as `f3z` with CDP `Page.setWebLifecycleState frozen` (8 s) then `active`; a refusal is recorded as NOT RUN with the browser's reason.
  The verdict always states "NOT OBSERVED is never acceptance of A1".
- **DV-f4a** (safety): a bench commit with `waitMs` 10000 and no frame; the page polls `measure_stage_status` until `waiters` is 1, marks `waiters 1`, the host force-stops on that mark.
  The commit names an old target (written first, 256 KiB) as `finalKey`. After the restart: the new key absent, no `risu-write-<id>.tmp`, the old target exact, `measure_stage_status`
  `entries` 0 and `waiters` 0. A mark that never arrives, a kill that fails, or a commit answered before the kill is a MISS (not a pass); wrong old bytes is SAFETY-FAIL.
- **DV-f4b**: the same, then CDP `Page.reload` on the `waiters 1` mark. After the reload the state body samples `measure_stage_status` every 50 ms: `waiters` must read 0 within 1000 ms of the
  body's start (the time since the reload was issued is reported too), the new key absent, the old target exact, no tmp, `entries` 0. Limit: the new page's boot sweep may be over before the first
  sample, so "within 1 s of the sweep" is bounded by the first sample after the page is ready, not by the sweep itself.
- **DV-f4c**: waiting commit, the frame is staged 2 s later (`stage`), the commit answers ok, the host force-stops on the `commit answered` mark; the new key must read back exact.
- **DV-f5** (binding A1): visible page, `holdAcks(true)`, `writeProduction` of 64 MiB (frames of the page's own writer, measured through a `postMessage` wrapper that lists the frame seqs), then
  `heldAckSeqs()` is compared with that list (sorted equal, count equal to the frames posted) before `releaseAcks()`. Pass: write ok, byte-exact after the force-stop and restart, held equals posted,
  `latched` false during the hold and after the release, `waiters` 0 and `entries` 0 after, a follow-up 8 MiB framed write completes (frames > 0, not latched). INVALID RUN (not FAIL): the page
  was not visible, the hooks saw more than one write id, a held seq the write never posted (a batch frame), or the channel and the hook counts differ; the driver retries up to 3 attempts.
  Limit (amendment request in the report): "page budget 0" is not observable, `stageSlotStats` is not on the bench handle; the verdict lists it under `notObserved`.

## adb argument forms the rows need (all through `Agents\Tools\device-guard\adbg.mjs`, `--serial <serial> --own-ports <port> --own-package io.github.yor42.risutanium`, as common.ps1 sends them)

| Form (after `--`) | Used by |
|---|---|
| `shell getprop ro.product.model` | every row (model check) |
| `shell dumpsys battery` | RowStart thermal gate (every row) |
| `shell dumpsys thermalservice` | thermal log (every row) |
| `shell input keyevent KEYCODE_WAKEUP` | RowStart, Launch, f3 wake |
| `shell input keyevent KEYCODE_SLEEP` | thermal cooling steps, f3 screen-off |
| `shell am start -n io.github.yor42.risutanium/.MainActivity` | Launch (restart after a kill), f3 wake |
| `shell pidof io.github.yor42.risutanium` | PidOf, Launch, EnsureApp |
| `forward tcp:<port> localabstract:webview_devtools_remote_<pid>` | Launch, EnsureApp |
| `forward --remove tcp:<port>` | Launch, run end |
| `shell am force-stop io.github.yor42.risutanium` | ForceStop (f1, f3, f5, restore), cdp-drive.mjs `kill` action (f4a, f4c) |
| `exec-out screencap -p` (with `--out <file>.png`) | Shot (row ends) |
| `net-status --serial <serial> --log <file>` (guard verb, not an adb form) | Net (RowStart, Launch) |

No `KEYCODE_HOME`, no `dumpsys gfxinfo`, no `meminfo`, no `pm clear`, no input tap. CDP traffic goes through the forwarded port with `cdp.mjs`, `cdp-drive.mjs`, `cdp-fcap.mjs`,
`cdp-lifecycle.mjs` and `restore-inpage.mjs`. The lease renewals use `workflow-control.mjs lease-renew` (not adb).

## Limits

- Nothing here was run on a device; the selftest proves the scripts against a stub page, not the page (the stub's `commit` and `writeProduction` are written to match the described Rust wait and writer).
- DV-f2 is DESIGNED, NOT DEMONSTRATED until a device run; the pre-fix run needs the S5 RS APK installed.
- DV-f5 page budget exactness and the "within 1 s of the boot sweep" of DV-f4b are bounded as written above.
- A bench `stage` after the ack registers its slot only after the commit may have settled (DV-f2), so it can orphan a slot for the 70 s hold; no row asserts the page budget on it.
- DV-f3 on a Note 9 may not freeze the page at all when the screen turns off; "NOT OBSERVED" is then the honest result and is never acceptance of A1.
