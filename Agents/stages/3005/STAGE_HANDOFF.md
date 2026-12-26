# #3005 stage handoff

Date: 2026-12-26. Branch `claude/streamerr`, PR #3033 (`Closes #3005`). Reviewed commit: 481ebd205 (main 4df19609d merged in).

- **Done:** a server error inside a streamed OpenAI-style or Responses reply fails the reply, shows the error and keeps its text. Replies recovered from Android and scheduled replies (OpenAI format, Responses, Claude) follow the same idea.
- **Decisions:** MC-16880 to MC-16883 in `Agents/mc/streamerr.md`.
- **Gates:** Gate 1 round 1 `[EDITORIAL]` (`GATE1.md`); Gate 2 round 1 `[EDITORIAL]` (`GATE2.md`), corrected in 5afd522d2. `CHECKLIST.md` wins over `PLAN.md`.

## Architecture
- `openAIChatStreamTransform` and `responsesStreamTransform` never write a server error into the text. They hand it to `onServerError` and end. A caller that passes no `onServerError` does not learn of the error.
- The live loops (`wrapToolStream`, `wrapResponsesToolStream`) raise the error after the received text has been taken, and before any tool call of that round runs.
- Android: the first round is owned by a native record. Its source is left open on an error (`preventCancel`), and `awaitSourceEnd` waits at most 2 s for the record to close before the failure is raised. The 2 s count only while the page is visible.
- `replayStreamRecord` returns `failed`. The reconcile places such a reply as interrupted, with the failed note. The scheduled intake writes the failure to the state file, then consumes the records, then acknowledges.
- The host's row keeps saying `done`; `newerEntry` lets a state-file `failed` of the same run win.
- `liveRunStream` no longer decides whether a server error fails the reply.

## Changed files
Source: `process/request/openAI/{shared,requests,responses,responsesStreamTransform}.ts`, `nativeReply/{streamReplay,reconcile}.ts`, `bootstrap.ts`, `process/utility/schedules/{scheduleIntake,scheduleClaimPort,nativeClaimPort}.ts`, `lib/Playground/PlaygroundSubtitle.svelte`; comments only in `process/index.svelte.ts`, `process/request/{request,anthropicStreamRead}.ts` and `process/utility/schedules/scheduleState.ts`. Tests: see the PR.

## Tests
- The reproducers failed on the old code, and every planned mutant fails a test. The ledger function is new, so its rows have no result on the old code.
- After merging main: the changed test files and the related tests of #3021 and #3022 passed, 673 tests in 17 files.
- CI: see the PR for the result on the final commit.
- Not done: a device run, a request to a real provider. The 2 s wait and `preventCancel` were seen only on Node streams.

## Open
- Errors inside a Google Gemini stream: #3001.
- The known limits are listed in the PR text.

## Next
#3000 and #3024 change `openAI/requests.ts`, `openAI/responses.ts` and `process/index.svelte.ts` after this PR is merged. Keep the order in both loops: server error first, then check for calls, then retire the record, then run the calls.
