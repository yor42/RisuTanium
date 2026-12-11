# #1734 stage handoff: cold start on the 965-character library (docs-only PR)

Date 2026-12-11. Base origin/main ded0e6c04. Branch `claude/1734`, PR "Refs #1734" (parent #282 stays open for the maintainer). No application code changed; no MC entries (no decision made; MC block 10360..10369 unused).

## Completed
- Phone 1 (the pool granted it; lane A ruled any granted Note 9 is fine), lease r1734-b: reset, MEASURE APK of 340202b1d (the #282 build) installed, `home-1000-shelf.bin` (965 characters) imported, 6 MEASURE cold starts + 2 profiled starts (7, 8), all on Home. End helper released clean.
- Findings: `Agents/Findings-2026-12-11-1734-cold-start-965.md`.

## Key results (against #282, 485 characters, same phone and build)
- Longest task 487-502 ms (was 354-368), long-task total 3.15-3.34 s (was 1.84-1.95 s), 29-31 long tasks (was 13-15).
- Home first mount task at 1.6 s is about 100 ms larger; `home-first-frame` 2164 ms (was 1968).
- New: 10-12 tasks of 50-100 ms every 2.1 s from 6 s to 32 s (750-930 ms total); INFERENCE: the idle-net scan (`saveLoop.ts` IDLE_NET_INTERVAL_MS = 2000), not identified in this run.
- 32 s maintenance group: 5-7 tasks, 524-685 ms (was 4-5, 423-532).
- Unchanged: entry-module task (318-357 ms), 2.4 s idle callback, FCP, document start.

## For lane A / the maintainer
- Open follow-up: analyse `msr-7.cpuprofile` / `msr-8.cpuprofile` (in %TEMP%\risu-1734\p1, 29-39.5 s window, cadence tasks at 29.8-30 s) to name the function of the 2.1 s tasks. None filed.
- Device: lease released clean; the end helper `pm clear`ed the app, so phone 1 holds no profile.
- Not run: NORMAL build, phone 2, Tab S9.
