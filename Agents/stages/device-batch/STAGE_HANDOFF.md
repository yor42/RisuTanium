# Stage handoff: device batch 2026-12-11 (docs only)

PR from branch `claude/device-batch-2026-12-11`, no closing keyword. Tickets named: #1672, #1677, #1678, #1703, #1673, #1634 (S-B, stays open), #1733, #1720 (all others closed).

## Completed
- One MEASURE release APK and one debug APK of origin/main `7e0535e23` (MC-10453); two phones in parallel under leases `devbatch-p1` and `devbatch-p2`; both ended clean.
- Results and evidence paths: `Agents/Findings-2026-12-11-device-batch.md` (10 PASS, 3 INCONCLUSIVE, 0 FAIL, 1 maintainer-owed row for D5 and D6). Decisions: `Agents/mc/device-batch.md` (MC-10450..10453).

## Changed files
`Agents/Findings-2026-12-11-device-batch.md`, `Agents/mc/device-batch.md`, `Agents/stages/device-batch/STAGE_HANDOFF.md` (all new). CI skips `Agents/**`; no CI-covered file imports them.

## Unresolved
- #1703 T2-UI-D2 leave-flush isolation (rerun with a force-stop inside the 1 s window); #1720 D5 and D6 (maintainer's launcher steps); T5-D3 heap and archived state; D4 legacy-bridge selection; A6 step wall time and CPU profiles.
- Phone 1 rows (A6, A10, #1720) have no `device --claim`: the lease was released and the phone retaken before claims were recorded.
- Proposed tickets (not filed) are in the findings.

## Next
None for this batch. Raw files: `%TEMP%\risu-devbatch\` (scratch, not durable); the fixtures' generator scripts are in `%TEMP%\risu-devbatch\scripts\`.
