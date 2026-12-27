# Stage handoff: #2611 + #2570, PR #3069

One PR for both tickets. There is no next stage of these two; the tickets that waited for them are listed below.

## What this PR delivers

- **#2611:** a scheduled reply keeps the tool steps of its run: name, file path for folder tools, outcome. Never arguments or output. The main chat screen shows the stored steps of every saved reply under a closed line "Tool steps (n)", also for older chat replies that already stored them.
- **#2570:** the next run of a conversation reads the replies that still wait on the server and adds them to its request. The runner still never writes the save (MC-16980).
- Waiting replies count toward the token cap. If they make the request too long, the oldest are left out of that request only.
- A run skipped for the token cap or for length says why in the toast and in Settings.

## Decisions

- Maintainer: MC-16980 to MC-16986 in `Agents/mc/schedsteps.md`. MC-16987 to MC-16989 are unused.
- Architecture: `DESIGN.md` (r2); `CHECKLIST.md` wins where they differ.
- The steps are an optional member `steps` in the record's `blob`, without a `needs` token. A token would make older pages hold the reply.
- Steps give way first, everywhere: in the record, in a waiting question's entry and in the saved turn.
- Read order of the runner: list, bodies, then a proof that its tree is current. A page commits an import before it removes the record, so this order neither misses nor doubles a reply.
- No clear answer from the server: nothing is claimed and the slot waits for a later pass, up to the 15 minutes that exist.

## Main files

- `src/ts/process/utility/schedules/schedSteps.ts` (new): limits, cutting, reader. `unattendedRun.ts`: the collector. `scheduledRun.ts`, `pausedCall.ts`: records, entries, landings. `scheduleIntake.ts`: `scheduledPairOf`, shared by the import and the runner.
- `src/ts/process/utility/schedules/waitingReplies.ts` (new): reader, `withWaiting`, `waitingTokens`, `fitWaiting`. Wired in `scheduledRunBoot.ts`.
- `src/lib/Utility/SavedToolSteps.svelte` (new), `PausedCallStep.svelte`, `UtilityScreen.svelte`. `runCopy.ts`, `ScheduledRunsSection.svelte`.
- `server/node/server.cjs`: the two GET outbox routes take any signed-in key. DELETE stays closed to the runner's key.

## Older versions

- 0.1.4, 0.1.5 and older servers ignore `steps` in a record and import the reply without steps. They keep a turn with `steps`, `stepsOmitted` and `asked` without loss.
- A runner page on an older server gets 403 for the list and runs as before, without the waiting replies.
- `.bin` leaves Utility conversations out, as before. `.rtb` carries the turns.

## What changed for waiting tickets

- **#3045 (stage A of #2603, desktop):** the collector sits in the loop (`RunLoop.steps?()`, `RunContext.steps`), so the desktop gets it with `loopFor`. Stage A passes `ctx.steps()` through `fitTurnSteps` onto the assistant turn that `produce` gives to `settleAssistantTurn`.
- **#2679 (folder grants in scheduled runs):** a call allowed by a grant appears as a step with `via`; no extra work for the list.
- **#2461 (Iris app data):** a new tool is listed by name only. Its arguments stay out unless `redactedStepSummary` learns to show something.
- **#2458 (ledger, audit):** the skip reasons `conversation-cap` and `prompt-too-long` are shown now; the stored values did not change.
- **#2715 (plugin models):** a plugin run must send its request through `promptMessages(copy, withWaiting(saved, sent), ...)`, as `attemptOnce` does.
- **#2610 + #2459, #2986 (questions and web push):** an entry's `blob` can now hold `steps`. A listing or push built from an entry must not pass them on without need.

## Test results

- Stage reports: `impl-code1.md` to `impl-code4.md`, `locales.md`, `fix1.md`. By hand on a real server: `MANUAL.md` (M1 to M5).
- Reviews: `g1-r1.md` [EDITORIAL]; `g2-r1.md` [REJECT], one finding, fixed; `g2-r2.md` [APPROVE] at 2b2d39842.

## Known limits and leftovers

- The known limits are in the PR text and in `DESIGN.md`, "Risks and trade-offs".
- #3072 (blank lines at the start of replies that used tools without streaming) was found here and is not fixed here.
