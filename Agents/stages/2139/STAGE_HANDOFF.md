# #2139 stage handoff: slow-plugin popup after returning from the background

## Done (PR on branch `claude/slowplugin`)
- Cause confirmed from source: `createHeartbeat.tick` only discounts hiddenness it observes itself. A WebView paused as a whole runs no timers, so after resume the outstanding ping showed `now() - sentAt >= slowMs` with `hidden === false`, and the guest's own stall gap was reported on the next pong.
- Fix at the watchdog, limits unchanged: `Heartbeat.resume()` (called from `visibilitychange` when visible, `resume`, `pageshow` in `factory.ts`, listeners removed in `terminate()`), and a tick-gap check (`HEARTBEAT_SUSPEND_GAP_MS` = 20 s) that discards the outstanding ping and the guest stall.
- Files: `src/ts/plugins/apiV3/pluginWatchdog.ts`, `factory.ts`, `pluginWatchdog.test.ts`, `Agents/mc/2139.md` (MC-12420).
- Tests: R-k, R-l, R-m reproducers fail on the base (false `slow` event, missing `resume`), pass after; G-n guard and the existing slow cases stay green. `pnpm check`: 0 errors.

## Owed: Note 9 device row (issue stays open, PR uses `Refs #2139`)
Both Note 9s were leased when the PR opened (ab2125 expired, lua2127 released-unchecked); lane A said to open the PR without the row.
1. Build slot first: `lease-acquire --pool android-build ...`, build an APK of the merged fix (release the build slot before taking a phone: lock order). 
2. Then `lease-acquire --pool note9`, reset via `workflow-device-reset.mjs start` with the APK and its sha.
3. Import a synthetic V3 plugin, background the app for several minutes (Wi-Fi off, `net-status` readback), return, and read the toast and watchdog state over CDP. Pass: no slow-plugin toast after returning. Control: a synthetic plugin that busy-loops about 5 s still warns.
4. Playground rules: `docs/workflow/live-checks.md`, `Agents/Tools/device-guard/README.md`; one device-runner subagent per run; the session writes the device rows (MC-2713) and closes the issue by hand after the row passes.
