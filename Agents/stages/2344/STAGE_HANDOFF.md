# #2344 B-2b2 stage handoff: PR-A1 (page claim path and intake, dormant)

Session 2026-12-20, worktree `b2b2`, branch `claude/b2b2`, base origin/main `bad527082`. PR-A1 is `Refs #2344` and `Refs #2150`; neither issue closes here (MC-13709 3). Next stages: PR-A2 (preparer, writers, reconcile), then PR-B (export warning with 8 locales, Kotlin F3 backstop, `SCHED_SYNC_OPEN` flip, `Closes #2344`).

## Completed (PR-A1)
- **S1:** bridge wrappers and the probe in `schedHost.ts`; `nativeClaimPort.ts` (claim, noteAttempt, claimState polling cancel path, settle, stranded converter); arm authority (the state file's arm drives the native port's snapshot, so an owed entry is never recorded `needs-confirmation`); Android owner and boot selection (unknown probe never selects the state-file port); `scheduleHostLifecycle.ts` hub (`registerIntake`, visible, hidden, busy set); `abortScheduledRuns(cause, ids?)`; typed events; `SchedSyncProbeTest.kt`.
- **S4a/S4b:** stamp holder (`baselineStamp`, unknown fails closed); `importScheduledPair`; `saveAndWait` moved to `storage/commitWait.ts` with a shim; `scheduleVerdict.ts`; `scheduleIntake.ts` (settle-gated consume, ack last, held/deferred never acked); wiring statement in the boot (awaited; a rejected import fails the boot closed).
- **Gate 2 remediation:** `scheduleRecordKey.ts` attributes blob-less UNREADABLE outbox listings to their occurrence by the deterministic record key (attempts 1..8, TS derivation pinned to the Kotlin vectors); `exists` without a save mark fails closed.
- No Kotlin production change; `SCHED_SYNC_OPEN` stays false.

## Gates
Plan: designer revisions 1-5, Gate 1 `g1-r1..r4` [REJECT], `g1-r5` [EDITORIAL]; senior-advisor `ADVISOR.md` after three rejects; maintainer rulings MC-13700..13709 in `Agents/mc/b2b2.md`. Implementation: Sonnet coders (S1, S4, remediation `rem1.md`), mutants 24 + 26 + 5 killed in scratch copies. Gate 2 (opus-reviewer): `g2-a1-r1.md` [REJECT] F1 (unreadable record stranded), F2 (`exists` + no mark); `g2-a1-r2.md` [APPROVE]. Accepted deviations: S1 2 (a cancel before the run starts ends `failed: stopped`), 3 (native owner built in the boot), 4 (stranded converter set through `setStrandedClaimConverter`), 6 (probe state semantics); S4 usage modelKey, the fifth `importScheduledPair` parameter.

## Tests
`node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/android src/ts/bootstrap src/ts/storage/tests/store2 src/ts/pluginImport`: 643 files, 15,085 passed, 72 skipped, 0 failed (reviewer and orchestrator). svelte-check 0 errors. Kotlin `SchedSyncProbeTest` passed in a scratch gradle copy (S1 coder). CI is the full run.

## Leftovers
1. PR-A2 per `PLAN.md` (A2 sections); it starts from merged A1.
2. PR-B per `PLAN.md` Open items: pre-flip arms Android refuses, post-flip armed schedules that become non-transiently refused, possible small Kotlin change for the pick-to-claim window, device rows (stale residual hide event, R2), update of the flip tests (`SchedBridgeTest.kt:111`, `SchedClaimsBridgeOpsTest.kt:498`).
3. Gate 2 non-blocking: a SHA-1 padding vector gap and a lone-surrogate id divergence in `scheduleRecordKey.ts` (theoretical); the reason label on a blob-less live listing.
4. Governance: the sonnet-coder worktree auto-grant did not apply because the hook saw the main checkout as cwd; exact grants were registered per coder. MC block 13700..13709 is used up; more entries need a new block from lane A.
5. The shared `node_modules` junction was created in the worktree (ignored).
