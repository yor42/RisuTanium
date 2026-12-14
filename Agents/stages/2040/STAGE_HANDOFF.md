# Stage handoff: #2040 hidden streamed reply with notifications OFF (devphone2d)

Date: 2026-12-14. Branch `claude/devphone2d`, docs-only PR "Refs #2040" (no closing keyword; lane A closes by hand once the question is accepted as answered).

## Completed

- Source design trace, then 20 valid reps on Note 9 phone 2 (build `8ca3aeb8b`, APK `f732a2cb`): 10 OFF and 10 ON, 10 by HOME and 10 by screen off, arms alternating, 45 s hidden, mock `--delay-ms 3000 --chunk-delay-ms 1000`.
- Result: applied while hidden in 20 of 20; foreground service up in every rep; native notice only in ON reps. Details: `Agents/Findings-2026-12-14-devphone2d.md` and the four raw results.

## Decisions

- MC-11910 to MC-11912 in `Agents/mc/devphone2d.md` (finding, build reuse and lease handling, marker count is not an applied signal).

## Unresolved / leftovers

- Window 2's non-applied OFF rep is unexplained and not reproduced. If it matters, the next probe is a long hide (minutes), battery saver or a restricted standby bucket, with `Page notice savePending` and `dumpsys activity services` read; `foregroundServiceType` was never seen in the dump.
- No defect found; no app-code change; no new issue.

## Next stage

None planned. Lane A closes #2040 by hand when it accepts the finding.
