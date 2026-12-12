# #1804 stage handoff, 2026-12-12

## State
- Branch `claude/1804` off `origin/main` 621fbe273. Docs only (findings, MC entries, this file). PR uses `Closes #1804`.
- Rulings: MC-11320, MC-11321 in `Agents/mc/1804.md`.

## What changed
- `Agents/Findings-2026-12-12-1804-home-mount-profile.md`: per-component profile of the ~418 ms Home first-mount task on a Note 9 (current main), with source-map attribution.

## Evidence
- Raw files outside the tree in `%TEMP%\risu-1804\` (`run2\`, `analysis\`, `dist-map\`), listed in the findings.

## Device state left
- Both Note 9 leases released; the controller marks phone 1 (`29f3cde9193f7ece`) and phone 2 (`2ac80128013f7ece`) `needsReset` for the next holder. Phone 2 now holds the MEASURE build of 621fbe273 (test key) with the synthetic 485-character profile. Phone 1 is untouched (debug-signed install from an earlier ticket).

## Next stage
- #1740 implements MC-11320 (rail rows effect re-run, ActivityGrid ResizeObserver, lazy rail tooltips) on `claude/1740`; its device row re-measures the task with this method on phone 2.
