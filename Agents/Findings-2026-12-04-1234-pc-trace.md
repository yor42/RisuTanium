# Findings 2026-12-04: #1234 PC before/after frame trace (PR #1285)

Refs #1234. Measurement only; no application code changed. All numbers are **desktop-emulated, diagnostic** (desktop Chrome, CPU throttle), compared against the MC-7120 PC bar (6x throttle, largest rAF gap <= 50 ms). They are not Note 9 numbers and prove nothing about Android WebView.

## Verdict

- **The PC bar FAILS for PR #1285 (head 5de291f97).** Expand all on the 112-card template, 6x throttle, 6 runs at 411 px: largest rAF gap 334 to 751 ms (median 525), against 6,172 to 16,497 ms (median 10,692) on origin/main. The staging cuts the worst stall about 20x, but it is 7 to 15 times over the 50 ms bar in every run.
- **Unthrottled (1x) the same build passes the bar**: largest gap 17 to 33 ms in 6/6 runs (origin/main: 300 to 400 ms). The 6x bar is therefore the binding clause, and the failure only shows under throttle.
- **No frame is ever clean under 6x while staging runs.** During the staging window about 108 of about 150 frames exceed 50 ms and 15 to 104 frames exceed 100 ms (per run), because one body costs more than a frame at 6x (see SYNC_BODIES below). Time until the last body mounts is 8.7 to 20.5 s at 6x (main: 6.2 to 16.5 s, all at once), i.e. staging does not shorten total work, it only spreads it.
- Collapse all (record-only): 6x gap median 375 ms on the PR vs 968 ms on main; 1x 17 ms on both.
- The "Expand all" label did not wrap on this PC in either build (411 px: button 120.7 x 44 px in both; the 44 px is the min-h-11 floor). PR adds `whitespace-nowrap` (computed `nowrap`; main computed `normal`). The Note 9 wrap came from the phone's font metrics; a desktop run cannot confirm or refute the fix. Row stays owed on the device.

## SYNC_BODIES 4 / 6 ms: do they need tuning?

INFERENCE (no per-frame attribution trace was taken; this is from the gap numbers only).

- Per body cost is about 3.6 ms at 1x (main: about 400 ms / 112). At 6x that is about 22 ms by that arithmetic, yet the measured per-frame gaps are 100+ ms and the first gap is 334 to 751 ms. So the first task (4 sync bodies plus flushing the 112 toggles/open state) and each later "at least one body per frame" frame cost far more than the linear scaling predicts. The 6 ms budget cannot help when one body alone exceeds it: the rule "at least one body per frame" makes the per-frame floor the cost of one body.
- Because the first gap (334 to 751 ms) is the synchronous part, lowering SYNC_BODIES from 4 to 2..8 would shift it by at most a fraction; it is unlikely to reach 50 ms. The handoff's tuning range (SYNC_BODIES 2..8, budget 4..10 ms) is therefore unlikely to meet the bar, and the cause (what else runs in the click task and in each staged frame, e.g. list-wide re-render or layout of the opened cards) needs a profile before any change. That would be a plan-level question, which this session does not decide.
- Next step if the maintainer wants the PC bar met: one Chrome performance trace (CDP `Tracing`) of a 6x run on the PR build, to split the first task and one staged frame into script, style/layout and paint. Not done here.

## Method

- Hardware: Intel Core i9-13900KF, 64 GB RAM, Windows 11 Pro. Browser: installed Google Chrome 158.0.8127.89 (headed). Playwright 1.65.x installed only in `%TEMP%\risu-pc-1234\pw` (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`, no browser download, system Chrome reused via `connectOverCDP`). No repository file, package.json or lockfile touched.
- Chrome started only through `Agents/Tools/chatshell-cdp/launch-chrome.mjs` (proxy belt, `launch-readback.json` shows `--proxy-server` and `--host-resolver-rules` present); risuai.xyz and Discord blocked; only Chrome's own background hosts show in `proxy-refusals.jsonl` (google update/telemetry, plus openrouter.ai and raw.githubusercontent.com, both listed as expected in the harness README). Profile and outputs under `%TEMP%\risu-pc-1234`, outside the repo. CDP port 9470; app ports 6293 (origin/main) and 6294 (PR).
- Builds: `vite build` in detached scratch worktrees (node_modules junction, no pnpm): (a) origin/main 215978d8f, (b) refs/pr/1285 5de291f97 (merge-base is 215978d8f, so the only difference is the PR). Each served by `server/node/server.cjs` from its own scratch folder with a throwaway password.
- Fixture: synthetic only. Fresh empty profile, default character, Studio switch on (`risuStudio.enabled`), preset "New Preset" > Advanced, template grown from the 13 default items to 112 by 99 "Plain prompt" adds (mostly empty items; matches the R12-P1 recipe of mostly empty plain items, not its two edited cards). The same `save` folder was copied to the PR server, so both builds read identical data.
- Per run: reload, open the form, resize to the test viewport (411x773, or 1280x900), set `Emulation.setCPUThrottlingRate` 6 (or 1), install an in-page rAF chain and a longtask observer, idle 400 ms, click Expand all in the page, record rAF timestamps until every card body is non-hidden with children (plus 700 ms), then click Collapse all and record again. "Largest gap" is the largest rAF delta from the last pre-click frame onward. "Time to last body" polls every 10 ms. The in-page recorder is a diagnostic hook (README: hooks can perturb); it is a plain rAF chain, the same kind of sampler used for the phone numbers.
- Longtask entries only exist for tasks over 50 ms; "-" means none.

## Raw per-run numbers (ms)

Expand all, 411 px, **6x throttle**:

| run | main max gap | main 2nd gap | main time to last body | PR max gap | PR 2nd gap | PR time to last body | PR frames >100 ms |
|---|---|---|---|---|---|---|---|
| 1 | 8,607 | 200 | 8,648 | 751 | 284 | 18,630 | 104 |
| 2 | 11,810 | 284 | 11,853 | 484 | 434 | 15,153 | 83 |
| 3 | 6,172 | 250 | 6,199 | 334 | 200 | 8,657 | 15 |
| 4 | 9,574 | 367 | 9,619 | 567 | 350 | 20,470 | 87 |
| 5 | 16,497 | 367 | 16,540 | 434 | 384 | 15,429 | 82 |
| 6 | 14,412 | 167 | 14,445 | 751 | 284 | 16,954 | 103 |

Collapse all, 411 px, 6x (record only): main 634, 1,034, 901, 1,401, 701, 1,184; PR 484, 233, 250, 467, 334, 417.

Expand all, 411 px, **1x**: main max gap 400, 300, 400, 367, 367, 400 (time to last body 432, 316, 422, 390, 391, 422); PR max gap 17, 33, 33, 33, 33, 17 (time to last body 854, 1,182, 911, 1,070, 913, 973). Collapse all 1x: 17 ms on both except one main run at 50.

Expand all, 1280 px, 6x: main max gap 5,905, 11,860, 8,257, 12,093, 7,573, 6,038; PR 367, 500, 417, 517, 334, 534. Collapse all: main 450, 934, 917, 1,134, 684, 601; PR 467, 367, 467, 384, 600, 333.

Raw JSON per configuration (with every frame summary) stays in `%TEMP%\risu-pc-1234\res-*.json` (not committed).

## Limits

- Desktop-emulated; throttle is a lower bound and the host is best-case hardware (MC memory: i9/3090 numbers are lower bounds). The Note 9 row (MC-7120 <= 120 ms, no second gap > 100 ms; Collapse all gap; label at 411 px) is still owed.
- 6x main gaps (6 to 16 s) are far above 6 times the 1x gap (about 0.4 s): throttled runs look superlinear (likely memory/GC pressure on top of CPU). Treat 6x absolute values as order-of-magnitude; the before/after ratio and the bar comparison are the stable part.
- The recorder is an injected rAF/longtask logger, not an observer-free read.
- Fixture items are mostly empty, as in R12-P1; long texts were not measured.
