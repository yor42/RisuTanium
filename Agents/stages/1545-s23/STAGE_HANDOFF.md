# #1545 Steps 2 and 3 stage handoff: design and sizing done (docs only)

Date 2026-12-09. `Refs #1545`. Base `origin/main` `8a842082e`. Branch `claude/1545-s23`. No application code changed.

## What this stage produced

- [PLAN.md](PLAN.md) r4. It covers:
  - the crash-window analysis per step, platform behaviour, and the gain bounds from the Step 1 device numbers;
  - invariants D1, D2 and I1 to I8;
  - required tests: Rust step-order and crash-state tests against a shared step-trace fixture, plus the batch-path replay harness;
  - mutants, acceptance scenarios A1 to A8, risks and the proposed tickets.
- [mc/1545-s23.md](../../mc/1545-s23.md):
  - MC-9760: the first maintainer answer, superseded;
  - **MC-9761**: maintainer, "Bake-off; never accept window";
  - MC-9762: orchestrator rulings; items 5 and 6 are replaced by MC-9763, and item 3 stays dormant;
  - **MC-9763**: S is a measure-only ceiling, and the premise of the MC-9761 question is corrected.

## Architectural decisions

- **Step 2 ships for every batch caller.** One directory fsync per batch, the per-file fsync kept, and the reply only after every sync has returned. Its only new crash states are unreferenced orphans, which the temp sweep, the marker prompt and GC already handle.
- **Step 3 ships only an arm with one checked fsync per file.** The candidates are:
  - **H**: held temps, a checked writeback kick, a per-file fsync, the renames, then one directory fsync.
  - **Hc**: the same with concurrent fsyncs, through a generic `sync_concurrently` that returns one result per path.

  The rule: ship the faster of the two for every caller if it beats Step 2 by more than about 1 ms per put; otherwise stop at Step 2.
- **P (plain `syncfs`) and S (`syncfs` plus per-file error reads) are measure-only ceilings.** They never ship from this plan. On kernel 4.9 no per-file check after `syncfs` reports every error class. S is not closed: if its margin over the result exceeds about 1 ms per put, T3 asks the maintainer whether to open a separately gated S design ticket.
- Every arm renames only after its data commit, then syncs the directory once ("order B"). The native import's order is not reused.
- The native order is proven in Rust. The replay harness proves only the page protocol and recovery.

## Gates

| Step | Verdict |
|---|---|
| Sizing (investigator) | spot-checked by the session |
| Gate 1 r0 (`opus-reviewer`) | [REJECT] (evidence chain; misframed loss window) |
| `senior-advisor` | PROCEED WITH CHANGES |
| Maintainer | re-asked with the corrected facts (MC-9761) |
| Gate 1 r1 | [REJECT] (A8 ordering, S condition, parent-sync test) |
| Gate 1 r2 | [REJECT] (S again) |
| `senior-advisor` escalation | PROCEED WITH CHANGES: S becomes measure-only, MC-9763 |
| Gate 1 r3 | [REJECT] (Hc result gathering below the test seam) |
| Gate 1 r4 | **[EDITORIAL]**; E21 to E24 applied (Gate 1 passed) |

Reports are in `%TEMP%\risu-b715\1545-s23\`: `sizing.md`, `g1-r0-result.md` to `g1-r4-result.md`, `advisor-result.md` and `advisor-esc-result.md`.

## Tests

None run. This PR is documentation only. The plan specifies the tests for T1 to T3.

## Unresolved

- Whether `/data` on phone 1 is ext4 (phone 2 is).
- Hc's real gain.
- The cost of a bare cache flush on the Note 9.
- Directory-flush durability on Windows and macOS.
- The gain on f2fs devices (unmeasured).
- On Android, seccomp is believed to send SIGSYS for a disallowed system call rather than return `EPERM` (recalled). This matters only if T3 uses the raw system call route instead of `dlsym` (PLAN Section 4.3).

## Next stage instructions

Lane A offers the tickets of PLAN Section 10:

- **T1**: the batch-path replay harness, the shared step-trace fixture, and the fixture path added to `rust-check.yml`. Test-only. Gate 2 by `opus-reviewer`.
- **T2**: Step 2 (R-S2a to R-S2f, R-CS, mutants M-S2-* and M-P*), plus the H, Hc, P and S measure arms behind `feature = "measure"` with release-absence markers, plus device rows A6 and A7 on Note 9 phone 1. It runs after T1, or in parallel once the fixture format is agreed.
- **T3**: ships the A8 winner (H or Hc), or closes with the findings. It may ask the maintainer about an S design ticket.

Each implementing session reads PLAN.md r4, MC-9761, MC-9762 (items 1 to 4) and MC-9763. It pastes the binding items into its brief as a numbered checklist (MC-329) and starts from the latest `origin/main`.
