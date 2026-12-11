# Stage handoff: #1761 part 1 (name the tasks at about 34.2-34.5 s)

Single stage, measurement only, one docs PR (branch `claude/1761`). Closing keyword: `Refs #1761` (part 2 stays open). Parent #282 stays open.

## What changed
Docs only: `Agents/Findings-2026-12-11-1761-34s-tasks.md`, `Agents/mc/1761.md` (MC-10510), this file.

## Result
The tasks are one save-loop pass, the first module-scope idle-net tick (30 s after the loop start): `plan -> splitTree`, with `finishTree` (77-96 ms: shard loop 42-57 ms, fixed fields 25-45 ms) as the main part of the last, longest synchronous continuation. Measured on Note 9 phone 2, MEASURE build of `7e0535e23`, 965-character fixture, 4 CPU profiles plus 1 plain start. The old 150-190 ms task at 32.5 s was the maintenance GC mark (re-read from the #1734 profile), a different task. Trigger kind and wall time are inferred, not logged.

## Tests / verification
No code. doc-verifier check of the claims: see the PR body.

## Unresolved / next stage
None started. Part 2 (code ticket, not begun): MEASURE-gated marks in `saveLoop.ts`, `savePassMeter.ts`, `maintenance.ts`, then maybe a yield in the `finishTree` shard loop or reuse of shard digests after boot (critical contract: Gate 1, `opus-reviewer`). Starts only after the maintainer is asked.

## Device
Phone 2 lease `r1761-n9` released clean. No device rows owed.
