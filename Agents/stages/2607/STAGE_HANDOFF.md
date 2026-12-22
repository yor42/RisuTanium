# Stage handoff: S3b-1a (Node always-on, #2607, part of #2454)

Branch `claude/nodes3b1a` off `origin/main` `498b3ed58` (S3a-2, PR #2714, merged). `nodeCommandsOpen()` stays false in production (MC-14540), so the card switches are unreachable until S4b; the Tauri skip and the Android refusal are live.

## What shipped
- **Definition members** (`scheduleRunRule.ts`, `runCommands.ts`): `tools: true` (intent marker, not authority, MC-14240) and `onException: 'deny'|'skip'|'notify'` (absent or unknown string = `deny`, MC-14242). A non-`true` `tools` or non-string `onException` makes the entry inert. `buildRunItem`/`applyRunEdit` write or delete them; unknown members survive edits. Entries without the members hash exactly as before; the record guard is unchanged and still passes the names.
- **Arm `auth`** (`scheduleState.ts`, `scheduleArmHash.ts`, `runCommands.ts`): optional `{tools, files}`, `files` only with `tools`; written only by `writeArm`; never in the hash input; malformed or files-alone reads off; a restore clear empties arms with it (MC-14693, MC-14213, MC-14243).
- **Hosts without tools** (`scheduledRun.ts`, `schedulePrepare.ts`, `runCopy.ts`, `scheduledRequestRest.ts`): new code `tools-marked` (D-1): Tauri page runner skips before the claim and reports; Android preparer refuses. Node runner still meets `tools requested` until S3b-2.
- **Seam** `scheduleToolHost.ts` (new): async `scheduleToolHost()` (D-2; module-graph rule), `fileOperationsAvailable() = false` (S3b-1b wires it), `fileOperationLimits()`.
- **Card** (`ScheduleRunCard.svelte`, `ScheduledRunsSection.svelte`): full switches on a tool host with an assistant only (MC-15310); a single turn-off-only "Use tools" switch for a `tools` run where the full controls are hidden (MC-15311); Save disabled until the host check answers; assistant name falls back through `assistantLabel`.
- 14 new en keys with all 7 locales.

## Decisions
MC-15310, MC-15311 in `Agents/mc/nodes3b1a.md` (both product rulings).

## Gates
Plan `PLAN-S3b1a.md` (designer, from plan r4 `Agents/stages/2454/PLAN-S3b-S4a.md`). Gate 1 r1 [EDITORIAL] (`g1-r1.md`, dispositions `DISPOSITIONS-G1r1.md`). Gate 2 r1 [REJECT] (`g2-r1.md`: S1 false restore sentence, S2 untested no-assistant null), dispositions `DISPOSITIONS-G2r1.md`; Gate 2 r2 [EDITORIAL] (`g2-r2.md`; E-A..E-D fixed in session, E-C with a new card test killed by its mutant).

## Evidence
Tests are mutant-demonstrated, not base-demonstrated: about 35 coder mutants, 13 of 14 reviewer mutants at r1 and mutant Q after remediation killed; guard-fragment mutants (`tool`, `auth`, `exception`) killed by `scheduleRecordGuard.test.ts`. svelte-check 0 errors; schedule, card, section and locale tests green.

## Limitations (PR body)
- Feature dark until S4b; Node `tools:true` items still meet `tools requested` until S3b-2.
- No base-red runs recorded (mutant kills used as red evidence; Gate 2 accepted).

## For the next stages
- S3b-1b (#2608): rewire `fileOperationsAvailable()` to WS's `nodeWorkspaceAvailable()`; the "File operations" switch and limits line then render.
- S3b-2 (#2609): replace `tools requested` on Node with the unattended decision; `onException` drives it.
- Serial on `server.cjs`: W1b #2616, M1 #2619, S3b-2 #2609, #2612 are staged by lane A one after another.
