# Findings 2026-12-12: webp `toBlob` on the Android WebView does not stall (#1800)

Measurement ticket from #1771 T1 (`Agents/Findings-2026-12-11-1771-toblob-survey.md`, caller A2: `portraitDisplay.ts` `browserDeps.encode`). Authority: #1800, MC-7895 (soft perf bars). No application code changed. Base: `origin/main` b90a6cef1, where `portraitDisplay.ts:102` still calls `canvas.toBlob(resolve, 'image/webp', 0.9)`.

## Result: nothing to fix

**webp `toBlob` costs 0.11 to 0.6 s per call on the Note 9 WebView and is asynchronous; the fixed ~4.1 to 4.2 s stall belongs to jpeg (and png per `canvasEncode.ts`), which `portraitDisplay` does not use.** Routing the portrait encode through `toDataURL` would make it synchronous on the main thread for the whole encode and gain nothing in wall time, so the ticket's fix branch is refuted.

## Measurement

Device: Note 9 phone 1 (`SM-N960N`, Android 10, WebView Chrome/156.0.8078.47), lease `t1800-note9`, synthetic canvases only (gradient plus 400 translucent circles), Wi-Fi off before and after (`net-status` `wifi_enabled=off associated=no`), no reverse, lease released clean by the reset helper. Page: the installed RisuTanium app used only as a WebView host over CDP (`Runtime.evaluate` of `Agents/stages/1800/evidence/bench.js`, which touches no app state). **App build unpinned:** the pinned `measure-signed.apk` (sha256 866F2B16...97A8) failed `install -r` with exit 1 and no captured error text, so the installed build was used; the benchmark does not depend on the app build, only on the WebView. 3 rounds, 4 repetitions per cell, rounds 20 s apart; raw JSON in `Agents/stages/1800/evidence/bench-round{1,2,3}.json`, rows in `device-result.md`.

`wall` is the call-to-result time in ms; `lag` is the largest gap between 5 ms timer ticks during the call (main-thread block seen by the page). Ranges are over the 12 repetitions after the first of each round (the first rep of each webp cell runs 1.5 to 2x slower, a warm-up).

| Canvas | Encode | wall (steady) | lag | Output |
|---|---|---|---|---|
| 512x768 | webp 0.9 `toBlob` | 108-133 ms | 13-19 ms | 32.2 KB |
| 512x768 | webp 0.9 `toDataURL` | 111-130 ms | 0 (blocks: sync) | 32.2 KB |
| 512x768 | jpeg 0.9 `toBlob` | **4068-4092 ms** | 12-116 ms | 49.8 KB |
| 512x768 | jpeg 0.9 `toDataURL` | 45-77 ms | 0 (sync) | 49.8 KB |
| 1024x1536 | webp `toBlob` | 284-345 ms | 30-65 ms | 50.8 KB |
| 1024x1536 | webp `toDataURL` | 226-283 ms | 0 (sync) | 50.8 KB |
| 1024x1536 | jpeg `toBlob` | **4138-4170 ms** | 14-50 ms | 84.7 KB |
| 1024x1536 | jpeg `toDataURL` | 100-134 ms | 0 (sync) | 84.7 KB |
| 1440x2160 | webp `toBlob` | 506-602 ms | 55-122 ms | 78.0 KB |
| 1440x2160 | webp `toDataURL` | 406-586 ms | 0 (sync) | 78.0 KB |
| 1440x2160 | jpeg `toBlob` | **4177-4239 ms** | 34-72 ms | 131 KB |
| 1440x2160 | jpeg `toDataURL` | 125-195 ms | 0 (sync) | 131 KB |

Reading (MEASURED, one device, one WebView): the `lag` column for `toDataURL` is 0 because a synchronous call starves the timer until it returns, so the timer cannot show its block; its block equals its `wall`. For `toBlob`, the wall time is mostly off the main thread (lag at most 122 ms against a 4 s wall for jpeg, and at most 122 ms against ~0.5 s for webp). So webp `toBlob` blocks the page for at most ~0.12 s per call, while a `toDataURL` webp would block it for 0.1 to 0.6 s. The jpeg/png `toBlob` stall is wall-time latency, not a measured main-thread block, which also differs from the `canvasEncode.ts` header's "on the main thread" wording (an observation, not a ticket).

## Consequences

- **A2 closes as no change.** `portraitDisplay.ts` keeps `toBlob` webp. The job runs one at a time with a 15 s timeout, far above the measured worst case (0.6 s at 1440x2160).
- **#1801 (regression guard) must allowlist or exclude this caller.** Its premise ("empty once the portraitDisplay caller is fixed") no longer holds: a guard on every `.toBlob(` would fail on a call that is fine for webp. Narrow the guard to image/jpeg and image/png `toBlob` (the measured stall) instead, or keep `portraitDisplay` on a permanent allowlist with this finding as the reason.
- **#1767's jpeg route stays right:** jpeg `toBlob` is 4.1 s on every size, `toDataURL` jpeg 45 to 195 ms.
- Quality/size are identical between the two webp routes (same byte counts), so the format question the ticket kept open does not arise.

## Limits

One phone, one WebView version, synthetic canvases with moderate detail (real portraits may encode slower, in both routes alike). Measured on canvas sizes up to 1440x2160; the app can ask for a maxSide up to 3072 (the screen's long side rounded up to a 256 step), not measured, but the toBlob webp scaling (0.11 s to 0.55 s from 0.4 to 3.1 Mpx) suggests about 1.2 s at that size. The 4 s figure for png was not re-measured here. No Fold 7, no Tab S9.
