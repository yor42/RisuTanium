# S0 result: Node always-on headless runner spike (#2449, part of #2395)

Date: 2026-12-21. Base: `origin/main` `ef18e6644e65c5f4b4ef34daffc1783ebdbbdf34` (the worktree was clean; nothing in the app tree changed by the spike). Throwaway spike: scratch PC, scratch server on ports 6800/6801/6871 owned by this session, synthetic library, nothing committed to the app tree, no RisuAI or Realm service contacted (the mock model endpoint was a local port; all external hosts blocked). The maintainer's PC desktop sandbox profile was not touched (own Chrome profiles under `%TEMP%`).

Raw logs and harness (all under `C:\Users\yor42\AppData\Local\Temp\risu-b715\nodes0\`, `LOGS` = `logs\`, `H` = `h\`):

| Probe | Raw log | Series / data |
|---|---|---|
| N5-b (i) | `LOGS\nb2.log` (part 1), `LOGS\nb-run1-aborted.log` (aborted first run, kept) | `LOGS\nb2-results.json` |
| N5-b (ii) schedules, presets | `LOGS\nb2.log` | `LOGS\nb2-results.json` |
| N5-b (ii) connections, `proxyConnectionId` | `LOGS\nb4.log` | `LOGS\nb4-results.json` |
| N5-b (iii) restore | `LOGS\nb3.log` | `LOGS\nb3-results.json` |
| N5-d minified build, 75 min, idle | `LOGS\ndmin.log` | `LOGS\ndmin-series.jsonl` (150 samples) |
| N5-d unminified build, 70 min, a turn every 5 min | `LOGS\nd.log` | `LOGS\nd-series.jsonl` (140 samples; timer fields invalid, see Limits) |
| N5-d timer re-check, 12 min, turns every 2 min | `LOGS\ndt.log` | `LOGS\ndt-series.jsonl` (24 samples) |
| T-0 | `t0\t0-a-result.txt`, `t0\t0-b-result.txt`, `t0\t0-a-nodefine.txt` | `t0\meta-a.json`, `t0\meta-b.json`, `t0\entry.ts`, `t0\build.mjs` |
| Build, library | `LOGS\build.log`, `LOGS\build-nomin.log`, `LOGS\gate-patch.json` (`LOGS\bin3.log` and `LOGS\tree.log` hold only a vitest run and are not evidence) | library counts: `c806\runs\stage1\lib500\tree.json`; library tree `c806\data\lib500\pristine`; restore archive `c806\bin3.bin`; per-server `c806\data\<tag>\requests.jsonl` |

Statistics come from `H\stats.mjs <tag> <skipMinutes>` over the series files (first 10 min skipped for `nd` and `ndmin`, 3 min for `ndt`). Harness: `H\lib.mjs`, `drv.mjs`, `smoke.mjs`, `nb2.mjs`, `nb3.mjs`, `nb4.mjs`, `nd.mjs`, `nd2.mjs`, `peek.mjs`, `q.mjs`, `patch-gates.mjs`.

## 1. Verdict per probe against the D0 §9 branch table

| Probe | Observation | Branch row that applies | Effect |
|---|---|---|---|
| N5-b (i): runner appends a turn to a Utility conversation an attended page has open | The attended page **parks** (it received the new conversation key list from the peer and its fast-forward rule refuses it), both when the attended page was clean and when it was dirty. See 2.1 | "The attended page parks": before the S3a plan, a designer revises §3 (schedule-owned conversation in its own page unit, or delivery through an intake) | S1 and S2 unaffected; **S3a is gated by that revision** |
| N5-b (ii): attended page edits a schedule, preset or connection while the runner is open | Schedule edits: 8/8 fast-forwarded on the runner (1.0-2.0 s). Connection edits 8/8 and `proxyConnectionId` edits 8/8 fast-forwarded. Task-preset edits: 8/8 **parked** the runner. Zero silently stale | "fast-forwards, or parks (record the rate)": as planned, idle reload covers parking | S3a: the idle reload (see 2.2) must cover task-preset edits |
| N5-b (iii): a restore lands under a live runner | The runner parks with `tree-replaced`, shows the reload dialog, writes nothing afterwards (commit unchanged across the quiet window) and does not reload itself | "parks or reloads": as planned | S3a must supply the idle reload; the runner never reloads itself |
| N5-d: headless page, gate patched, real-scale library, tool-free turns, second page open, over 1 h | Memory flat, timers on time, no park, no page errors (2.4). Under the proposed bar of section 3 | "flat and under the bar, timers within a few seconds": **S1** | No idle recycle needed on the PC; the Pi row (S5) still re-measures |
| Signal: `docker stop` on the image | **UNMEASURED**: no Docker daemon on this PC and no Linux node (2.5) | Cannot select a row. S1 adds the SIGTERM/SIGINT handler regardless, and must measure signal delivery before relying on `CMD ["pnpm","runserver"]` | S1 carries a measurement obligation |
| T-0: pure modules import in Node | The real graph (variant a) and an `appStore`-stubbed graph (variant b) import in Node with one build-time define, `import.meta.env` (2.6) | "Pure modules import in Node": **no change** | The define is a one-line S3a build requirement |

## 2. Observations

### 2.1 N5-b (i)

Setup: a runner page and an attended page on one scratch server, 500-character synthetic library, the runner using the gate-patched unminified build (the gates are `kind !== 'tauri'` refusals in `scheduleState.ts`, `scheduledRun.ts` and `scheduledRunBoot.ts`, patched at five sites, `LOGS\gate-patch.json`). The runner appended a user turn and settled an assistant turn to a Utility conversation the attended page had open (writers in `conversationStore.ts`: `createConversation`, `appendUserTurn`, `settleAssistantTurn`). The attended page parked in both the clean and the dirty case. This matches the code: `fastForward/prepare.ts` parks explicitly on peer changes to the `utilityConversations`, `taskPresets` and `workspaces` key lists. Consequence: any schedule delivery to a Utility conversation is a peer change to the key list or entries, so an open attended page parks every time a scheduled run delivers. The reverse direction also parks: when the attended page created conversations C1 and C2, the clean runner parked (setup row of `nb2.log`, 1.5 s). Nothing was lost on either side; the parked page recovered on reload.

### 2.2 N5-b (ii)

Eight edits per kind, alternating attended-page edit then wait up to 5 s on the runner. Schedule: 8/8 fast-forwarded. Connection (`db.connections`) 8/8 and `proxyConnectionId` 8/8 fast-forwarded (`LOGS\nb4.log`). Task preset (`db.taskPresets`): 8/8 parked (`LOGS\nb2.log`, tally line). With a dirty runner (unsaved edit), a schedule edit from the attended page still fast-forwarded (1.0 s). A reload of the parked runner restored it (boot 0.4-0.9 s) with the edited preset visible. Consequence for S3a: a preset edit parks the runner until an idle reload; a runner parked mid-wait is a runner that silently stops running schedules, so the idle reload must be a supervised step, not a manual one.

### 2.3 N5-b (iii)

A restore (`c806\bin3.bin`) was applied through the server while both pages were live. The runner parked with `treeReplaced: true` and a dialog ("Your saved data was changed outside this tab. Reload to continue. Nothing in this tab is unsaved."), stayed parked for a 10 min window, wrote no request in that window (`writesByRunnerWindow: []`, `commitUnchangedByRunner: true`), and a deliberate in-page append plus settle on the parked runner returned ok in memory but produced no request to the server (the commit hash was unchanged afterwards; the writes stay local to the parked page and are lost on reload). A manual reload recovered it. The attended page's state during the restore was not recorded.

### 2.4 N5-d

Library: 500 characters, 5,000 chats, 73,206 messages (541 MB of message bytes), 180 modules, 28,094 files, 678.7 MB on disk (`c806\runs\stage1\lib500\tree.json`). A second (attended) page stayed open throughout. Memory is the sum of the Windows private bytes (`PrivatePageCount`, the commit charge) of the Chrome process tree (8-12 processes) for the runner profile, sampled every 30 s, the first 10 min excluded from steady-state figures. Hardware: i9 desktop PC with a high-end GPU and a Windows 11 host, so every figure is a **lower bound** for a 4 GB ARM or Linux host (see section 3).

| Run | Build | Load | Runner private MB, steady (min / mean / max) | Boot peak | Slope MB/h | Server private MB | Timers |
|---|---|---|---|---|---|---|---|
| `ndmin`, 75 min | minified | idle (no turns, `final: null`) | 342.0 / 357.2 / 364.5 | 477.4 | +5.9 | 99.4-100.3 | 4,477 ticks, max drift 22.3 ms, none over 1 s |
| `nd`, 70 min | unminified | one tool-free turn every 5 min (14 turns), mock model endpoint | 367.2 / 382.8 / 390.4 | 515.2 | +14.0 | 85.2-86.8 | invalid (double-counted ticks, see Limits) |
| `ndt`, 12 min | unminified | a turn every 2 min, guarded drift probe | 372.7 / 378.4 / 383.5 | 488.3 | +10.8 (12 min only, not meaningful) | 95.7-96.2 | 694 ticks in 694 s, max drift 15.6 ms, none over 1 s |

All three: zero parked samples, zero page errors, JS heap flat in the steady window (minified 35-42 MB; unminified 43-54 MB). The unminified build is 10-20 MB heavier than the minified one in private memory, so the bar below comes from the minified run; turns ran only on the unminified build (the minified run was idle), so the turn cost on a minified build is inferred, not measured. Turns settled in 4-8 ms against a local mock endpoint, so they measure store and save-loop growth, not a real model's stream.

### 2.5 Signal check

UNMEASURED. the Docker CLI (29.8.1) is installed but `docker info` failed to reach the engine (`dockerDesktopLinuxEngine` pipe missing, the daemon is not running), and no Linux node was available; starting a daemon and building/pulling the image was out of scope for a scratch-only spike. Static facts for S1 (no probe needed): `Dockerfile` runs `CMD ["pnpm","runserver"]`, and `runserver` is `node server/node/server.cjs` (`package.json`). With pnpm as PID 1, signal forwarding to the node child is not guaranteed; `server.cjs` has no signal handler today, so S1's SIGTERM unlink test needs one in any case. S1 measures `docker stop` (time and exit code) on the real image, and changes `CMD` to `node server/node/server.cjs` if the handler does not run.

### 2.6 T-0

`t0\build.mjs` bundles `entry.ts` (the schedule modules `scheduleArmHash`, `scheduleClaimPort`, `scheduleState`, the claim registry, due, ledger, record guard and grace) with esbuild for Node: variant a keeps the real module graph (dynamic imports external), variant b stubs `appStore`. Both import in Node and compute the arm hash and `isArmed`; variant b also runs `writeScheduleArm`, `patchScheduleState` and a claim through a state-file claim port against the stub. Without a define the import fails at `src/ts/process/memory/measureFlag.ts` (`import.meta.env.DEV`, `t0-a-nodefine.txt`). Fix is a build-time `define` for `import.meta.env`, not a code change. Note that this proves import and the arm/claim functions, not the runner pass loop.

## 3. P7 memory bar proposal (4 GB class)

The maintainer sets the bar; this is the proposal (MC-14371, to be confirmed). Cite the hardware: an i9 PC, 678.7 MB synthetic library, minified build, Windows private bytes. These are lower bounds: ARM and Linux Chromium differ (V8 pointer compression, allocator, the GPU process), and Windows private bytes undercount compared with Linux PSS. Argue the ratio, not the absolute figure.

| Metric | Measured (PC) | Proposed bar |
|---|---|---|
| Runner page tree, steady after 10 min | 357 MB mean, 364.5 MB max | at most 600 MB (about 1.6 x the PC figure, for ARM/Linux overhead) |
| Runner page tree, boot peak | 477 MB | at most 800 MB |
| Growth over 1 h or more | +5.9 MB/h (minified, idle), +14 MB/h (unminified with turns) | at most 20 MB/h over 1 h or longer; above that S4a adds a periodic idle recycle |
| Node server | about 100 MB | at most 150 MB |
| Sum (runner + server) | about 460 MB | under 1 GB, leaving at least 3 GB for the OS and other services on a 4 GB host |

The attended page is a separate browser (the user's own), not charged to the bar. A second headless page costs about as much again (the measured attended tree was 315-351 MB in `ndmin`, 355-366 MB in `nd`), so the bar assumes one runner page.

## 4. QM-3 precursor facts for S4a

- The image runs as root, which blocks Chromium's sandbox; S4a either runs the image as a non-root user or passes `--no-sandbox` (the latter is a security choice for the maintainer; not decided here).
- Chromium must be installed in the image (it is not today); the browser process tree had 8-12 processes, so the supervisor must reap the whole tree, not one pid. On the PC, killing the harness did not kill the browsers (an observed trap, handled by explicit tree kill).
- Resource-timing buffer caps at 250 entries; do not use it as a request counter in the runner health check (use the server request log).
- The minified build mangles function names, so any in-page health driver must use exported hooks, not name lookup; the spike driver used an unminified build for exactly that reason.

## 5. What blocks or reshapes S1..S4a

1. **S3a: revise D0 §3 first** (N5-b (i)). Utility-conversation delivery from the runner parks every open attended page. Options named in the table: a schedule-owned conversation in its own page unit, or delivery through an intake. The measured rate is 100% (every append). S1 and S2 can go.
2. **S1: add the SIGTERM/SIGINT handler** and measure `docker stop`; switch `CMD` to direct node if the signal does not arrive.
3. **S3a: idle reload.** Task-preset edits park the runner 8/8 and a restore parks it `tree-replaced`; the runner does not recover by itself. The idle reload is mandatory, and must not run while a turn is in flight.
4. **S3a: build-time `define`** for `import.meta.env` wherever the schedule modules are bundled for Node (T-0).
5. **S4a:** the bar (section 3) pending the maintainer; the Pi row (S5) re-measures; QM-3 facts (section 4).
6. **New authority model (autonomy documents MC-14240..14244, `Agents/mc/autonomy.md`).** The spike runs tool-free turns and does not test the approval channel, so it changes nothing for S3b and S4a by itself. The effects to carry: the S3b approval channel must work with a runner that parks and reloads (an approval pending in a reloaded runner needs to survive in the server doc, not in page memory), and S4a's soak must include a parked-then-reloaded runner with a pending approval.

## 6. Limits of this spike

- Turns were direct store writes plus a mock fetch (a local endpoint), not the real `scheduledRun.ts` pass loop; the runner pass loop and real scheduled runs were not exercised, and no character chat was opened.
- Turns ran only on the unminified build; the minified run was idle. The `nd` timer fields double-counted ticks (a harness bug found afterwards) and are not used; the `ndmin` timers (22 ms) and the `ndt` re-check (15.6 ms) are valid.
- The gate patch covers five sites (`gate-patch.json`); a sixth gate, if one exists, would only appear in a real runner pass.
- Docker, the Pi and ARM were not measured. The library was synthetic (500 characters, 5,000 chats), and the memory bar is a proposal on PC numbers.
- The first N5-b run was aborted (browsers died with the harness) and re-run; its log is kept as `LOGS\nb-run1-aborted.log`.

## 7. Independent check

A fresh reviewer checks this document against the raw logs; its report path and verdict are recorded in `STAGE_HANDOFF.md`.
