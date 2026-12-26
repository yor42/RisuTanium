# Stage handoff: #2601, durable pause B2

Next stage: #2602 (B3, continuing the run after an approval). Start it only after asking the maintainer (MC-3622).

## What this PR delivers

The durable pause of B1 (#2600) is **switched on**. A schedule on the user's own Node server can be set to "Pause and ask me" with a time limit. When a run meets a file change that no saved permission covers, it stops, and any signed-in page of that server can answer.

- Schedule card: the choice, five time limits (1 h, 6 h, 1 day, 3 days, 7 days), and a limits line that is true under pause.
- Watcher: a page reads the waiting questions; a hidden tab about once a minute, only while a schedule uses pause or a question is known.
- One staying notice with Answer, one system notification per question, and a line per question in Settings > Reminders and scheduled runs.
- Answer window: Allow once, Always for this assistant, Deny, Decide later. Closing it keeps the question waiting.
- Conversation line: the file and what happened to it, above "Undo this reply".
- Server: a pause under the key of a record a restore dropped is refused (409), so the run reports the step instead of ending as paused with nobody asked.
- Also fixed (MC-16787): a run on the Node server never sent the schedule's own message to the model (in 0.1.4 and 0.1.5).

## Decisions

- Maintainer: MC-16780 to MC-16787 in `Agents/mc/pauseb2.md`.
- Architecture: `DESIGN.md` (r2). `runOnExceptionOf` still reads `pause` as `deny`; only `runPauseOf` reads it as pause, and every step that is not a pausable file change behaves as "Skip it and report".
- An approval sends back the `question` and `auth` of the read whose window was pressed. "Always" writes the assistant's file-changes setting first and posts only if exactly that one permission change happened.
- `pauseWatch.ts` is the only reader of `GET /api/schedule/pauses` for display. `pausedQuestions.svelte.ts` holds what screens show.

## Changed files

- Server: `schedulePauses.cjs`, `scheduleOutbox.cjs`.
- `src/ts/process/utility/schedules/`: new `pauseAnswer.ts`, `pauseWatch.ts`, `pauseNotify.ts`, `pausedQuestions.svelte.ts`; changed `pausedCall.ts`, `nodeRunnerTransport.ts`, `runCommands.ts`, `runCopy.ts`, `runNotices.ts`, `nodeOutboxDrain.ts`, `scheduleRecordKey.ts`, `scheduledRun.ts`, `scheduledRunBoot.ts`, `scheduleToolHost.ts`.
- Screens: `ScheduleRunCard.svelte`, `ScheduledRunsSection.svelte`, `ToolApprovalPrompt.svelte`, `UtilityScreen.svelte`, new `PausedCallStep.svelte`; `src/ts/alert.ts`.
- 32 strings in `en.ts` and the 7 other locales.

## Test results

- Reports per stage with base failures and mutants: `impl-s12.md`, `impl-s3.md`, `impl-s4.md`, `impl-s5.md`. All named mutants were killed.
- Gate 1: round 1 [REJECT] (wording only), round 2 [APPROVE]. Gate 2: `g2-r1.md` [EDITORIAL], both corrections made. The later fix and corrections: `fix1-r1.md`.
- Manual try S1 to S7 on a local Node server: `MANUAL.md`, passed.

## Older versions

- The stored pause format is now in use and must stay readable from the first release on (MC-350).
- 0.1.4 and 0.1.5 run a schedule with `pause` as "Skip it and report"; saving an edit there stores that choice. They never touch `save/__schedule-pauses/`.

## Unresolved

- Not tried by hand: a real system notification and the browser's own permission question (headless Chrome has neither), an expired question, a restore during a question, two tabs with the same question, a production build.
- A closed notice comes back after a reload or when the question is asked again; a question asked again gives no second system notification.
- Three small test gaps from Gate 2 (`g2-r1.md`, improvements 2 to 4); the shipped code is right in all three.

## Instructions for #2602

- The run that paused has ended, and its landing is a reply without text and with one step. Continuing means a new run that reads this landing; do not reopen the old claim.
- `cardPauseNote` ("gives no reply. If you allow it, only that change is made") and `pauseStepUnavailable` stop being true once a run continues. Change them in the same PR, in all 8 languages.
- MCP servers: only `internal:folder` changes can pause. `createRunServices` runs in `produce` alone and is closed when the run ends, and the resume of an approved change opens no MCP connection, so today no token outlives a pause. A continued run must build its services anew and take a fresh token from the server (`bearerFor`, #2824); never store a token, a client or a transport in the pause entry.
- `DESIGN.md` section 13 and `p0/RESULTS.md` of `Agents/stages/2600/` hold the groundwork.
