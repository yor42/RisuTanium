# #2302 B-1b stage handoff: scheduled-run page runner (implemented, dormant)

Stage: implementation of B-1b, one PR (`Closes #2302`; refs #2194, which stays open, and #2150). Branch `claude/b1b`, planned and implemented on origin/main `46753e933`, then merged with origin/main `b288b2641` (R-1a #2314, M4 #2290, #2324 guard); the head commit is in the PR.

## Completed
- Sizing `SIZING.md` (investigator). Plan `PLAN.md` revision 2 (designer), with the Gate 1 round 2 editorials appended as binding.
- Gate 1, opus-reviewer, fresh each round: `g1-r1.md` [REJECT] (F1 refused reply read as done; F2 paused not re-checked; F3 grace before preconditions; F4 report-once; F5 mutants), `g1-r2.md` [EDITORIAL] E1-E9.
- Implementation (Sonnet coder; plan route "Sonnet coder under Opus review"): `impl1.md`.
- Gate 2, opus-reviewer, fresh each round: `g2-r1.md` [REJECT] F1-F7 (remediation `rem1.md`), `g2-r2.md` [REJECT] R2-F1 stale per-pass state (remediation `rem2.md`), `g2-r3.md` [EDITORIAL] E1-E4 (E4 applied; E1-E3 recorded here and in the PR body).
- Merge of origin/main `b288b2641`: three textual conflicts resolved by the orchestrator; adaptation to M4 (Sonnet coder, `merge1.md`); delta Gate 2 `g2-merge.md` [REJECT] F1 (bound Utility conversations ignored the binding), fixed (`merge1.md` "Delta fix"); delta round 2 `g2-merge2.md`.
- Maintainer rulings in `Agents/mc/b1b.md`: MC-13590 (outcomes are typed engine events only; no strings, `en.ts` keys or Svelte), MC-13591 (ships dormant; hermetic Vitest only; DV-1..DV-6 move to the UI follow-up). MC-13592 to MC-13599 are unused.

## Architectural decisions
- **New modules** under `src/ts/process/utility/schedules/`: `scheduleDue.ts` (pure due calculator), `scheduleRunTarget.ts` (preset id and arm-hash model input, following the assistant binding in either mode as the attended send does since M4), `scheduleRunEvents.ts` (typed events, the page-life delivered set, `deliver`), `scheduledRun.ts` (the runner, all state through `ScheduleClaimPort`), `scheduledRunBoot.ts` (boot pass and lazy runner start, `startScheduledRunsIfOn`).
- **Port changes** (`scheduleClaimPort.ts`): read-only `snapshot(items)` (never writes or creates the file; only requested run ids; non-run entries read `opaque`), `recordOutcome` refuses `switch-off`, `settle` accepts `skipped`/`missed`. No new persisted member; state file stays v1.
- **`scheduleArmHash.ts`**: `scheduleArmHashInput` (synchronous canonical string) split out; hash output unchanged.
- **Settle order (CC-B1)**: the reply is written, `saveAndWait` confirms its store2 commit, then the ledger is written. `done` never precedes a committed reply; a refused reply write never reads `done`; settle never consults `restoreInProgress`.
- **One claimed run per pass (amendment after `g2-r2.md` R2-F1, recorded per `g2-r3.md` E1)**: a pass ends after any claimed run and a fresh pass re-reads items, records, snapshot and caps; a stale re-read re-passes at most once; the post-claim stretch repeats the conversation cap and size check. PLAN commit 3 step 8 describes the earlier every-item pass; this paragraph supersedes it.
- **UC**: `reloadOpenConversation` exported (B-2b intake uses it); entry busy check (`utilityRunLive`) on send and the stale check; helper exports for the runner (`resolvePresetCopy`, `requestWithPreset`, `suppressesInterceptors`, `PresetPersona`, `newToolFreeLoop` and others). `utilityRuns.svelte.ts`: `onUtilityRunEnded`.
- **Boot**: `bootstrap.ts` lazily imports `scheduledRunBoot` after the reminders start; bootstrap's static graph is unchanged.
- **Dormancy**: no production path creates a switch, arm, item or ledger entry; the runner module loads only when `runs.on`.

## Tests
- Targeted runs: `pnpm vitest run src/ts/process/utility src/ts/bootstrap src/ts/storage` after the merge, 838 files / 19,088 tests passed (76 skipped, pre-existing); after the delta fix `src/ts/process/utility src/ts/bootstrap` 173 files / 3,408 passed. `pnpm check`: 0 errors. Final numbers on the head are in the PR body.
- Mutants: coder scripts plus reviewer-built mutants in `g2-r1.md`..`g2-r3.md`, all killed except: N35 (Node gate, defence in depth: the port refuses first), N45x (settle decide drops `sealed`: equivalent, the port refuses `sealed` first; distinct from the plan's N45, which is killed; `g2-r3.md` E3), M6 (`stale` never reset: latency only, `g2-r3.md` E2).

## Known limitations (accepted)
- Reports are at most once per page life (PLAN J5/O4, DESIGN I-B8 deviation); durable delivery is leftover L2.
- Scheduled replies send no assistant memory, hook context or automatic compaction (DESIGN L-B2), also for M4-bound conversations.
- Sequential runs can push a later slot past grace (PLAN R3); a stretch refusal after a grant consumes one daily run (R8); settle waits up to 120 s for the commit (R1).

## Leftovers for lane A
- UI follow-up (MC-13521, MC-13590, MC-13591; #2318 or a new ticket): L1 DV-1..DV-6; L2 event rendering, the "reply being written" strip and Settings rows, plus durable report-once (listener before `scheduledRunsAtBoot` or an event buffer, and a CAS `ackReport` port op), with the uncovered windows in `g1-r2.md` E6(b); **L2 must ship no later than L5**; L3 clock-glitch floor re-confirm; L4 the arm writer uses `schedulePresetId`/`scheduleRunModel`/`scheduleArmHash`; L5 the switch writer (off aborts in-flight runs; on calls `startScheduledRunsIfOn`); L6 `maxSchedules` at creation; L7 Run now / `done (by you)`.
- Re-homed from `Agents/stages/2301/PLAN.md` O4: "report-once marker and when `prior` clears" now sits in L2.
- B-2b: L8 `nativeClaimPort` implements `snapshot`, `settle` with `skipped`/`missed`, the `recordOutcome` `switch-off` rule, and L2's ack.
- Carried from B-1a `g2-r1.md`: `pageScheduleOwner` caches a rejected promise (no runner that page life); a `declined` settle leaves the claim to a later conversion.

## Next stage instructions
B-2a (#2303) and the UI follow-up read this file, `PLAN.md` (port contract and J1-J9) and `Agents/mc/b1b.md`. The runner depends only on `ScheduleClaimPort`; a native port must match the changes listed in L8. Each stage starts only after the maintainer is asked (MC-3621, MC-3622).
