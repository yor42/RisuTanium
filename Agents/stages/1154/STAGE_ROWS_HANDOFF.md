# #1154 stage handoff: device rows R1, R4, R2a, R3, R5 (documents only)

Branch `claude/1154-device-rows`, keyword `Refs #1154` (no closing keyword). Findings: `Agents/Findings-2026-12-04-1154-device-rows.md`. MC entries: `Agents/mc/1154-device-rows.md` (MC-7420 to MC-7426). The PR adds documents only.

## Result
- On Note 9 phone 1 (fresh `pm clear`, store rebuilt to E = 221,756, then 241,860) the native copy had no per-entry growth: about 4.4 ms per file throughout, 150,026 files in 662 s flat. D4 and G (phone 2) reached create 19.5 ms and rename 51.9 ms.
- R3 (32 shards) and R5 (temp subdir) were no better than flat; R4 (no fsync) was 15 times faster; R2a and R1 a/b/c matched the control.
- The rows' accept criteria assume the slow state, so they cannot discriminate. The mechanism of the original slowdown is still not established.

## Next
Run R1a on phone 2 (the D4/G phone) before any `pm clear`; compare with phone 1. No layout, temp-directory or durability change is justified by these rows.

## Leftovers
Single phone, n = 1 per arm; confirm 3 never appeared for 5,027-entry fixtures; no kernel counters; phone 1 is needsReset; scratch worktrees and run folders under `%TEMP%\risu-b715\1154rows\` are for lane A to dispose of.
