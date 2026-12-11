# Stage handoff: device batch 2, 2026-12-11 (docs only)

PR from branch `claude/devbatch-1211`, "Refs #1718, #1767, #1634" (no closing keyword; #1718 and #1767 are closed, #1634 stays open for S-E, S-A, S-D).

## Completed
- One MEASURE release APK of origin/main `09c0e6e0f` (sha256 signed `866F2B16...97A8`), one lease on Note 9 phone 2, ended clean. Results and evidence paths: `Agents/Findings-2026-12-11-device-batch2.md` (6 PASS, 3 INCONCLUSIVE, 0 FAIL, 1 NOT RUN). Decisions: `Agents/mc/devbatch-1211.md` (MC-10600..10602).

## Changed files
`Agents/Findings-2026-12-11-device-batch2.md`, `Agents/mc/devbatch-1211.md`, `Agents/stages/devbatch-1211/STAGE_HANDOFF.md` (all new). CI skips `Agents/**`; no CI-covered file imports them.

## Unresolved
- #1634 S-C restore rows (check and install passes, worker against knob) NOT RUN: no host-readable `.rtb` (save-dialog file name not captured).
- #1718 D-2: notice timing for the chunk rows and the control row INCONCLUSIVE; a runaway chunk freezes a send about 60 s (MC-10444 consequence).
- The 485-character library was replaced by the 965-character shelf (MC-10602); one run per arm.
- No `device --claim` recorded.

## Next
None required; the restore leg is a proposed follow-up. Raw files: `%TEMP%\risu-devbatch2\` (scratch, not durable).
