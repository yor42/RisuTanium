# Findings 2026-12-12: per-component profile of the Home first-mount task (#1804, for #1740)

Docs only. Closes #1804; feeds #1740 (rescoped by MC-11320). No application code changed. Labels: MEASURED = read from a named file or command; INFERENCE = reasoned. Raw files stay in `%TEMP%\risu-1804\` (not committed): `run2\prf-1..4.json` and `.cpuprofile` with chunk sources, `run2\report.md` (device run), `analysis\report.md` and its scripts (attribution), `dist-map\` (source maps).

## Setup

- Build: MEASURE release APK of `origin/main` `621fbe273` (`build-apk.ps1 -Kind release -Measure`), unsigned sha256 `4534630E6A4046CC17A751327DC71BA233D3B9AF8966AA2705688749A7014C6F`, installed with the test key.
- Phone: Note 9 phone 2 (`2ac80128013f7ece`), lease `r1804-n9b`, Wi-Fi off, device temperature 31.1-31.2 C before each start. Synthetic 485-character profile `m2-mix18k.bin` imported through the first-run restore (the install over the earlier test-key build left an empty profile). Phone 1 was not used: it held a debug-signed install, and replacing it would have wiped its data.
- Method: the #1731 scripts (`cold1731.ps1`, `attach282.mjs`, probe and reader) unchanged except for env and port; four cold starts (`am force-stop`, `am start -W`), CPU profile at 1 ms sampling from first evaluation to about 3.7 s, plus long-task, LoAF and mark probes. Start 1 lost its probe state (marks and profile only), so a fourth start was run; starts 2-4 are the data.
- Names: the profile frames were mapped through source maps from a PC rebuild of the same commit with `VITE_RISU_MEASURE=1` and `--sourcemap hidden`, whose JS files (865 in `assets`) are byte-identical (sha256) to the worktree `dist` the APK was built from. The #1731 profile had only minified names.

## Result

MEASURED (starts 2/3/4): the long task beginning at `loadedStore-set` lasts 418 / 418 / 419 ms (on `340202b1d` the #1731 LoAF entries for it were 424-433 ms). It is fully busy: JS ~396 ms, GC 13-21 ms, native ~5 ms. One LoAF script entry covers it (invoker `Scheduler.yield` continuation after #1742) with `forcedStyleAndLayoutDuration` 52 ms in all three starts. `home-first-frame` follows at 2114-2299 ms page time; the character library mounts in a separate later task (`home-library-mount`, 130-140 ms).

Exclusive buckets, median ms (each sample to the first matching bucket):

| Bucket | ms | Contents |
|---|---|---|
| Rail | 139 | `SidebarRail`, `SidebarAvatar`, `Sidebar` and its icons, the rail tooltip |
| Activity widget | 87 | `ActivityGrid` (compact), of which `measure` 52 |
| Home shell | 71 | `ChatScreen` > `DefaultChatScreen` > `HomeShell` > `HomeRoleplay` > `MainMenu`, `HomeTopBar`, `CommunityList` and the rest |
| Boot and data tail | 58 | `bootstrap.loadData` (`repairDatabaseIds` 14, `saveDb` 7, draft reconcile 6), `dbChangeEffects` 16-20 |
| Runtime and unattributed | 47 | Svelte flush and batch frames, `App.svelte` self, (program) |
| GC | 19 | |

Largest items inside them (MEASURED, median ms):

- `ActivityGrid.svelte` compact `$effect` → `measure()` (`width = element.clientWidth`): 52 self, equal to the LoAF forced-layout figure. It is the only layout read in the window. The rail's former 53 ms viewport read is gone (#1796 works); the next layout read now pays the same pending layout.
- `SidebarRail.svelte` rows `$effect`: lodash `isEqual(charImages, newCharImages)` about 40, with Svelte proxy `get`/`ownKeys`/`getOwnPropertyDescriptor` in the self table. INFERENCE: on the first run `charImages` is `[]` and the length check ends the compare at once; the effect also reads `charImages` (in the `isEqual` call), so assigning it schedules a second run in the same flush, which rebuilds the 485-row list and deep-compares it against the proxied copy. That second run is the cost. It needs a reproducer before it is relied on.
- Rail tooltip (tippy) set-up: 12.
- No character grid frame is in the window: a "first grid row" bucket is 0 ms.

## What this means for #1740

- The split as worded in #1740 (shell and the first grid row in the `loadedStore` task, rail and the rest after the first frame) has no grid left to keep: the library grid already mounts later.
- INFERENCE: the cheap wins are three local items, each larger than any single shell component: the rail effect's self-triggered re-run (about 40 ms plus the rebuilt list), the ActivityGrid forced read (up to 52 ms out of this task, though part of that layout moves into the first frame's own layout rather than disappearing), and the tooltip set-up (12 ms). Together they would bring the task to roughly 310-370 ms (low end 418 - 40 - 52 - 12 = 314; the high end allows for layout moving into the task's tail rather than disappearing). Moving the rail and the activity widget after the first frame would cut the task to about 190 ms but add a second task of about 200-225 ms and a one-frame-late rail.
- Maintainer ruling MC-11320: #1740 becomes the three targeted fixes, with no deferred mount.

## Limits

One phone, one build, n=3 complete starts, profiler on (it slows the page; durations are upper bounds), 1 ms sampling (items under ~4 ms are noise). The profile-to-page offset reported by the run did not fit the long tasks (it put idle samples inside them); the analysis aligned each profile empirically (offsets 487/478/457 ms, zero idle samples in the window, edges about ±3 ms); the cause of the mismatch is not established. A DOM read's cost is charged to the calling function. Which #1731 frame `Oe` was cannot be told from these files. The `isEqual` re-run explanation is read from source, not traced. Profile positions carry each function's start line, not the hot line; the rolldown runtime chunk has no source map (under 2 ms); the 47 ms runtime bucket mixes Svelte runtime frames and `App.svelte` self time.
