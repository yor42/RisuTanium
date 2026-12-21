# Stage handoff: #2449 S0 spike (Node always-on, part of #2395)

Branch `claude/nodes0` off `origin/main` `ef18e6644e65`; docs only. Result: `Agents/stages/2449/S0-RESULT.md`; MC entries MC-14370..14373 in `Agents/mc/nodes0.md`.

## Outcome
- N5-b (i): attended page parks on runner delivery; S3a needs a §3 revision first (designer chooses; MC-14373). S1, S2 unaffected.
- N5-b (ii): schedule/connection/pin edits fast-forward; task-preset edits park (8/8). N5-b (iii): restore parks the runner (`tree-replaced`), no server writes. S3a needs a supervised idle reload.
- N5-d: flat memory, timers on time; bar 600/800/20 MB, server 150 MB, confirmed (MC-14371).
- Docker signal check UNMEASURED (CLI present, daemon not running). T-0: imports in Node with a build-time `import.meta.env` define.

## Instructions for the next stage
- S1: add SIGTERM/SIGINT handler; measure `docker stop` on the image; switch `CMD` to direct node if the handler does not run.
- S3a designer: revise §3 delivery first; include idle reload, the `import.meta.env` define, and the runner pass loop (not exercised here).
- S5 re-measures on real 4 GB ARM hardware.
- Raw logs: `%TEMP%\risu-b715\nodes0\` (paths in S0-RESULT.md). Independent check: `%TEMP%\risu-b715\nodes0\review-s0.md` (verdict recorded below by the session).

## Unresolved
- Docker rows; real runner pass loop; minified build with turns; Pi.

## Independent check
Fresh `doc-verifier` (dispatch nodes0-review-1): 14 of 17 claim groups VERIFIED; 3 corrections (library count source, attended-tree range, stale log citations) were applied to S0-RESULT.md, and an unsupported "attended page also parked" in the restore probe was removed. Docker state was accepted as unmeasured (the verifier was not allowed to run docker). Report: `%TEMP%\risu-b715\nodes0\review-s0.md`.
