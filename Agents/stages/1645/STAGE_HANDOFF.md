# #1645 T2 stage handoff: Step 2 and the bake-off arms (code, tests, device rows done)

Date 2026-12-09. `Closes #1645`, `Refs #1545`. Branch `claude/1645-t2`, base `597f4c670`, code commit `d9533187c`, PR number in the lane A message. Next stage: T3 (#1646), started only after the maintainer is asked (MC-3621).

## Completed

- Step 2 in `src-tauri/src/store2_put_batch.rs` (MC-9930): per-file fsync kept, renames, one directory sync per distinct rename directory, a parent sync for created directories, reply only after every owed sync. Failed syncs mark the affected units unflushed; all owed syncs are attempted.
- Page reply parser relaxed for those shapes (MC-9931, PLAN 4.1 amended) with a conformance case and fixtures `verifiedBy "rust"`.
- No syncs for a batch with zero renames (MC-9932, an assumption on the PLAN's wording).
- Measure-only: Step 1 toggle, per-batch counters, bake-off arms step1/step2/H/Hc/P/S and a loaded option (`measure_bakeoff.rs`), release-absence check `Agents/Tools/device/release-absence.mjs` (MC-9933).
- T1 leftovers E1, E2 and E6 closed in the replay harness.
- Gate 2: `opus-reviewer`, contract store2 commit durability (power loss or kill mid-batch leaves a torn or lost commit): REJECT, REJECT, APPROVE (MC-9934).
- Device rows A6 and A7 on Note 9 phone 1: [findings](../../Findings-2026-12-09-1645-step2-bakeoff.md), MC-9935.

## For T3 (#1646)

- Per the A8 rule the winner is Hc (0.45 ms per put in the bake-off against H 0.71 and Step 2 3.9 to 6.7). Confirm on the real import first: the bake-off is synthetic and H and Hc were not run under load.
- S's margin over Hc is below 1 ms: no maintainer question about an S ticket.
- Ship only a variant with one checked fsync per file; P and S stay measure-only. The release `.so` is proven free of the measure markers (findings, "Release absence").

## Leftovers

- N2, N3: editorial wording, no change. F5: the bake-off scratch tree can survive a kill mid-run (measure build only).
- Phone 1 is `needsReset`; the next holder runs the reset helper.
- `uname -r` unrecorded (guard allowlist); kernel taken as 4.9 from MC-9760.
- Auto-fix cannot be enabled from this session.
