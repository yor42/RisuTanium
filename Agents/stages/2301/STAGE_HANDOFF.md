# #2301 B-1a stage handoff: scheduled-run ledger owner and claim behind a port (implemented, dormant)

Stage: implementation of B-1a, one PR (`Closes #2301`; refs #2194, which stays open). Branch `claude/b1a`, based on origin/main `24e49c2d1` (planned on `f220055ca`); the head commit is in the PR.

## Completed
- Sizing `SIZING.md` (investigator). Plan `PLAN.md` revision 2 (designer), with the Gate 1 round 2 editorials appended as binding.
- Gate 1, opus-reviewer, a fresh reviewer each round: `g1-r1.md` [REJECT] (F1: a seal landing during the grant write; F2: day token accounting), then `g1-r2.md` [EDITORIAL] E1-E9.
- Implementation (Sonnet coder): `impl1.md`.
- Gate 2, opus-reviewer: `g2-r1.md` [EDITORIAL] E-1 to E-7, all fixed in this PR. The orchestrator verified the remediation and its mutants (`impl1.md` "Gate 2 remediation"), because the coder's run was cut off by a container restart.
- Maintainer rulings in `Agents/mc/b1a.md`:
  - MC-13520: engine only.
  - MC-13521: the UI is a follow-up built with the frontend-design skill.
  - MC-13522: the switch is `runs:{on:true}`.
  - MC-13523: weekly days are 0-6, with 0 = Sunday.
  - MC-13524: malformed caps read the defaults; a malformed `day` refuses and is kept.
  - MC-13525 to MC-13529 are unused.

## Architectural decisions
- **New modules** under `src/ts/process/utility/schedules/`:
  - `scheduleRunRule.ts`: the `run` entry in `SCHEDULE_ACTIONS`.
  - `scheduleLedger.ts`: pure types, owner equality, `classifyClaim`, `readRunEntry`, `capsOf`, `dayOf`.
  - `scheduleClaimRegistry.ts`: the page-life `granted`/`inFlight` sets and the page owner.
  - `scheduleClaimPort.ts`: claim, noteAttempt, settle, recordOutcome, resolveAbandonedClaims and the stranded-claim conversion, all state-file implementations.
  - `src/ts/process/request/requestTarget.ts`: `requestTargetIdentity`, extracted from `request.ts` with unchanged behaviour.
- **R-1a1 shared files.** `scheduleState.ts` gains one export, `updateScheduleState(decide, refusals, after?, onEnd?)`: one locked chain step that checks the seal at the start, after the read and after the write. `chain`, `sealed`, `decode`, `copyOwn` and `putState` stay private. `scheduleRestoreClear.ts` composes the stranded-claim conversion into the clear's `release()`, still typed `() => void`. `scheduleActions.ts` registers `run`. The writer, the state-file version (v1) and the hook contracts are unchanged.
- **Owner** `{host, incarnation, instance}`. The incarnation is a random id generated once per page load (orchestrator decision D1). The Rust process-start UUID and the Kotlin incarnation are deferred to B-2a. So on desktop, a page reload within one process reads as a new incarnation.
- **Dormancy.** No production caller creates an item, arm, ledger entry or file. The port's first caller is B-1b's runner.

## Tests
- Targeted run on the tree (the schedules, request and storage folders) and svelte-check: results are recorded in the PR body.
- Mutants: the coder killed 54 of 55 on the first pass, then MA32 after adding a row. Gate 2 built MA10 and killed it. G-M2, G-M3 and G-M5 are killed after the remediation.

## Known limitations and carry-forwards
- `g1-r2.md` E2: an attempt whose write is refused does not have its tokens counted. That is at most one attempt per run, on a restore or a malformed `day`. Also, a wall clock moved back across midnight resets the day counters.
- `g2-r1.md` E-3: the post-write seal answer applies to `claim` and `noteAttempt` only. Terminal writes keep their result.
- `g2-r1.md` E-2: `recordOutcome` on an absent file creates it. There is no production caller yet.
- Out of scope, and pre-existing on base (from `g2-r1.md` E-1): a request for an unknown `xcustom:::` id goes to the default OpenAI host. Lane A decides whether it needs a ticket.
- **UI follow-up (MC-13521)**, for lane A to file:
  - the switch UI and writer, the caps editor and writer, the set-time card, the Settings list with the unreadable banner, and `run` creation, plus locales;
  - built with the frontend-design skill;
  - it also carries 2280 G2 F2 (`updateSchedule` can throw through `change`) and 2280 PLAN R5 (D1-2b `clearedNotImported` wording once arms exist).

## Next stage instructions (B-1b #2302)
Read this file, `PLAN.md` (S2 port contract, invariants I1-I10) and `Agents/mc/b1a.md`.
- B-1b injects `scheduleClaimPort` as the runner's `state` and wires the boot pass (`resolveAbandonedClaims`).
- Settle carries only tokens no `noteAttempt` has carried (E1).
- B-1b keeps `claimed` a run-only state (E8).
- R-1a (#2314) adds `remind` entries to the same ledger map. The port treats non-run entries as opaque and never rewrites them.
- Each stage starts only after the maintainer is asked (MC-3621, MC-3622).
