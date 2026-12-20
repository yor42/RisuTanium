# #2345 scheduled-run engine: stage handoff

Ticket #2345 (`Closes #2345`, `Refs #2150`), branch `claude/schedeng`, base origin/main `68bffb35c`. Rulings MC-13930..13937 are in `Agents/mc/schedeng.md`. Engine only; the UI that enables the switch is #2393; Run now and Done by you are #2346.

## Completed
- **Durable reports (state file).** One new persisted member, `reported: true`, on a run entry or its `prior` (state file stays v1, MC-350). `scheduleReportStore.ts` lists unshown failed/skipped/missed reports for the requested run ids and marks one by compare-and-set on slot, slotAt, state and at (sealed writes nothing). Every writer that creates a new state or time drops the mark (`newEntry`, `settle`, `interruptedRecord`). A non-claimed unshown outcome moves to `prior` when a newer slot is written; at most two pending per run; a third displaces the oldest, shown once best effort.
- **Pipeline.** Outcome written, then shown, then marked (at-least-once, MC-13930). `showReport` keeps its page-life key on take; `setReportDrain` and a coalescing `requestReportDrain` (union of ids, null wins, pending until a drain is registered) replay on listener attach and at boot. Registration order at boot: `bootReady`, status, drain, then `startScheduledRunsIfOn`. Runner stamps now come from the port, not `seams.now()`.
- **Native.** The intake is the only acker of host rows. Non-success branch acks a row only after it was shown or is not reportable (done, deleted or unreadable id); a withheld occurrence answers `deferred` and is re-offered; the success/import ack is unchanged. `reportsOf` drops `done` (MC-13931). The native drain adds `runIntake('report')` (new trigger).
- **Switch gate.** `runnerStatus()` (`waiting-for-host`, `running`, `gave-up`, `no-host`) with a `runner-status` event; a rejection before `bootReady` is `gave-up`; a rejected runner start is no longer cached (MC-13932, MC-13935).
- **L3** stays a documented limit (MC-13933); no port op, no Kotlin.

## Gates
Tier 2, critical contracts. Plan r1 (`PLAN.md`), Gate 1 `g1-r1.md` [REJECT] F1-F4, revision `PLAN-r2.md`, `g1-r2.md` [EDITORIAL] (N1-N4 in `AMEND.md`). Implementation by Sonnet coders (`impl-s1.md`, `impl-s24.md`). Gate 2 (opus-reviewer) `g2-r1.md` [EDITORIAL]: 40 mutants rebuilt in a scratch copy, all plan mutants killed; E2 and E3 wording fixes applied, E1 below.

## Tests
`node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/bootstrap src/ts/android`: 273 files, 5820 passed. svelte-check 0 errors (9 warnings, none in this diff). CI is the full run.

## Known limitations (PR body)
- L1: downgrade, then an outcome written by the older build, then upgrade can hide that outcome (at most the entry and its `prior` per id).
- L2: unreadable list items are treated like deleted runs; native failed rows of a run this build cannot read are acked unshown. A partly acked occurrence fires no `onIntakeSettled` (harmless).
- E1: on Android, failed, skipped and missed host rows stay in the host's claims file until a listener has shown them; the cap of two applies to the state file only (no production listener until #2393).
- Entries written before this build show up to two stored outcomes once (MC-13936).
- Four reviewer-extra mutants survive (test gaps in correct code), listed in `g2-r1.md`.

## Obligations for #2393
Keep any taken report even while the page is hidden; do not read `running` as "a runner is alive"; `runnerStatus()` stays `waiting-for-host` on a page that never calls `scheduledRunsAtBoot` (the read-only legacy page); mount the report listener (the engine replays on attach).

## Leftovers
1. Device rows DV-1..DV-6 plus switch-off in flight and a native-owned outcome: after #2393 (MC-13937).
2. #2346 (Run now, Done by you), the Node state file (MC-13676), refusal copy.
3. Orphan ledger entries of deleted runs remain (pruning UNVERIFIED).
4. Sonnet-coder worktree auto-grant did not apply (hook cwd was the main checkout); exact grants were registered per coder (same as #2344). The shared Workflow-State had 11 stale implement entries blocking the track cap; lane A reaped them.
