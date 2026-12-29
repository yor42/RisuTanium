# Stage handoff: #3141, Cohere model, VOICEVOX messages, paused scheduled replies

Date 2026-12-29. One stage, PR #3144, branch `claude/smallreq`. Rulings: MC-17620 and MC-17621 (`Agents/mc/smallreq.md`). Path key: S = `src/ts/process/utility/schedules`.

## Decisions in the code

- **Cohere** (`requestCohere` in `src/ts/process/request/request.ts`): `model` is the model's own id, or the typed name of a custom connection. `safety_mode: NONE` goes only to the two 08-2024 models and to a request without a name, as Cohere's documentation says. The four retired models are rows in `modelStatusTable.ts`; a stored choice is untouched.
- **VOICEVOX** (`src/ts/process/tts.ts`): `voicevoxStyle` picks the chosen style if the chosen speaker has it, else the speaker's first one. It stores nothing.
- **Unfinished replies:** the list of stop reasons is in `finishReason.ts` (`isUnfinishedStopReason`) and is shared by the background import and the app-open run. The turn is stored as `stopped`. The run's own verdict stays `done`, because it did produce a reply.
- **Server record:** optional member `unfinished: true`. A page that doesn't know it stores the reply as done.
- **The schedule's row** reads the state of the stored turn (`endedUnfinished` in S/runCommands.ts), so no new state is stored.
- **Test stand-ins:** `ScheduledRunsSection` and `scheduledRunsContinue` tests load the parser late and need `selIdState`. Ten sibling tests with the same stand-in don't load it.

## Checks

31 of the new and changed tests fail on the base's source files and pass with the change. The type check, the full tests and the build run in the PR's CI. Not tried in the running app, and no request was made to a real provider.

## Open

A `stopped` reply has no Continue button in the conversation; the background import has the same gap. The row tells the user to ask the assistant to continue.

## Next stage

None. Lane A merges the PR.
