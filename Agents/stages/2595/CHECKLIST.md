# nra implementation checklist (MC-329)

Accepted plan: PLAN-r2.md (r2), which builds on PLAN.md (r1) where it says "as r1", and on Agents/stages/2463/DESIGN.md sections 6-8. Gate 1 r2: [EDITORIAL], 0 substantive (g1r2.md). Carry these items in the build:

1. (g1r2 E1) Q-K is decided: MC-15046, key `derived/restore-interrupted/restore.flag`. Ignore Q-K / open items in the plan.
2. (g1r2 E2) RK1-RK4 fake call indices: use option (b): start from `seedSlot({ state: 'done' })` plus pre-filled `files` instead of a phase-1 run. Red-on-base must show RK1, RK2, RK4 failing for the stated reason (slot `done`, 1 follower text).
3. (g1r2 E3) Parametrize RK3 over {close fails, close answers `busy`, closer status read fails}; the status `k` counts after rule 7's raw status read. M34: note GK2 kills only a move above rule 7 (or add a no-writer row).
4. (g1r2 E4) `closeEndedNativeRtbJob` returns at once when `!isTauri` (as `assetCopyRunning`), and an `unavailable` refusal is a silent no-op. `realBootDeps.copy` passes the closer in BOTH branches (card and `box.card === null`).
5. (g1r2 E5) After the closer's `closed` answer, clear the native restore job flag (`setNativeRestoreJob(false)`; allowed by `nativeRestoreFlag.ts` contract). I12's exception names a failed closer status read too. The go-live `status-failed` residual is pre-existing; no change.
6. (g1 r1 advisory, adopted in r2) `markRestoreEnded` before `busy.end()` in both shells and in `restoreFile`'s finally.
7. Suites that run the real copy / `restoreFile` with fake timers and `isTauri` mocked: follow the plan's chosen approach (inject the store with a kind, or mock the marker module); never leave a test hanging on the 3 s bound.
8. No en.ts / locale / Rust / Kotlin change. Code comments state invariants, not history; no repo line numbers in comments. Match surrounding style and line endings; no formatter.
