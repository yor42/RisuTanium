# #1154 investigation handoff: why the native import copy slows as the asset count grows

Branch `claude/1154-slowdown`, closing keyword `Refs #1154`. Read-only; this PR adds documents only. Findings: `Agents/Findings-2026-12-02-1154-copy-growth.md`. No MC entry.

## Result
- Our code has no per-file cost that grows with N (READ); the growth is in kernel `open(O_CREAT)`, `fsync` and `rename` in the one flat `assets/` directory (create 3.6 to 19.5 ms, rename 11.8 to 51.9, fsync 2.6 to 5.7).
- Run G (started at 71,730 names) and run D4 (started empty) agree on one axis, entries in `assets/`, and G did not start fast, so a time-only cause is disfavoured (INFERRED, medium confidence). Device flash and CPU throttling are disfavoured by the stage numbers.
- Mechanism not established. Best fit: kernel-side waiting on the journal (H-J). A sharded layout is not guaranteed to help under H-J.

## Recommendation
Leave as designed. Queue rows R1 (state vs time) and R4 (fsync skipped, measure-only) first, R2a, then R3 (150k fanned into 32 new subdirectories after a reset) before anyone plans a layout change. Row definitions, fixtures and acceptance are in section 4 of the findings.

## Decisions owed to the maintainer
1. Is a one-off 150k to 220k-file import at about 50 to 100 minutes acceptable as is.
2. Only if R3 shows a per-directory cause: a physical shard of `assets/` (logical keys unchanged), a Tier 2 critical contract with MC-350/MC-470 migration terms; also whether the MVP holds real data now.
3. Option C (dropping or batching the per-file fsync) needs its own durability decision if R4 favours it.

## Device rows owed
R1, R4, R2a, R3 (and R5 after them), queued by lane A. R2a, R3, R4 and R5 need small measure-build changes under a ticket first.
