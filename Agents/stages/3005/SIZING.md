# #3005 sizing, 2026-12-26

Base: origin/main 3f5211ebe. Everything below was read in source unless marked. No provider request was made.

**Tier 2.** It changes what a recorded reply is recovered as (persisted read) and what a scheduled record is consumed as.

## Mechanism

- `openAIChatStreamTransform` ignores an `error` payload unless its caller passes `onServerError`. `readRound` in `openAI/requests.ts` passes it only when `arg.liveRunStream` is set, which only Hybrid does.
- Once the callback is set, `wrapToolStream` already raises the failure after the queued text was taken. The normal chat already treats a failed read as #2998 decided (`streamFailure` in `process/index.svelte.ts`).
- `liveRunStream` also changes the tool text and marks tool rounds. It must not be set for the normal chat.
- `responsesStreamTransform.ts` emits `error || result`: the JSON of the error replaces the text and the stream ends normally. For `response.failed` it stringifies the whole event; the message is in `event.response.error.message`.
- `anthropicStreamRead.ts` without `raiseErrors` appends `Error:<message>`. Only the replay reads it that way now.

## Recovery (`src/ts/nativeReply/`)

- `streamReplay.ts` replays the recorded bytes. It returns text, usage and stop reason, but no sign of an error.
- `reconcile.ts` `handleStream`: a record is `complete` when its outcome is `done`. A 200 stream with an error inside is `done`, so its text is applied as a finished reply.
- The wanted behaviour exists already for a stream with a broken connection: `complete: false`, `how: 'failed'`, the message keeps `interrupted`, one `failedElsewhere` note (MC-3560 P2, P4).
- To settle in the plan: a chat that is gone or in Trash (today a `done` record is parked, a partial is discarded: no received text may be lost here), a record that was parked already, a message that exists and is no longer interrupted, and records written by 0.1.3 to 0.1.5 (the format does not change; the rule applies when they are read).

## Scheduled replies

- In the open app (`scheduledRun.ts`, `attemptOnce`): a stream that errors gives `failed`. It is transient, so tried again, only when no text had arrived. The text is not stored. So a raised error is enough for MC-16881; check the reason word that is reported.
- Android, app closed: `scheduleIntake.ts` imports a `done` record of status 200 as a finished reply through `replayScheduledBody`. The host's row says `done`, and `offerReports` reports only what the row says, so a failure found in the replay needs its own report, the consume of the records and the acknowledgement. A crash between those steps must not lose the report for good or import the half reply. Where the last-outcome line of the run comes from must be settled too.
- Node: the runner reads the stream itself with `attemptOnce`; its records hold finished text (`node-text`). No intake change expected.
- #2601 (worktree pauseb2, PR #3015) works in this folder. Keep the change small.

## Other callers of a streamed reply

| Caller | On an error in the stream, after the change |
|---|---|
| Translation, summaries (SupaMemory, HypaV2, HypaV3), image prompts, emotion, suggestions, sub-tasks | `useStreaming: false`: the shared stream readers are not used. No change |
| Lua `LLMMain` and `axLLMMain` with `streaming` (`collectLuaStreamText`) | catches: `success: false`, `Error: ...`. Before: the half text as a success |
| Trigger effect "run LLM" with streaming (`collectStreamingText` in `triggers.ts`) | catches: the variable is `null`, as for a refused request. Before: the half text |
| Subtitles in the Playground (`PlaygroundSubtitle.svelte`, two loops) | no catch: the promise is rejected unhandled and the user sees nothing. Needs an alert |
| Hybrid on a service without tools streaming | `liveRunStream` is set: fails already for chat completions. New for the Responses API |
| V3 plugins that call a model | to be listed by the designer |

## What counts as an error

Read from public documentation or source on 2026-12-26:

| Service | Shape inside a 200 stream |
|---|---|
| OpenAI's Python client | raises for any truthy `error` in a chunk |
| OpenRouter, chat | `error: {code, message}` beside `choices: [{delta: {content: ""}, finish_reason: "error"}]`; may be the first and only event |
| OpenRouter, Responses | `response.failed` with `response.error`; a plain `error` event is possible |
| OpenAI, Responses | `error` event with `code` and `message` at the top level; `response.failed` with `response.error` |
| Ollama (`/v1`), llama.cpp | a chunk `{error: {...}}` without `choices` |
| vLLM | a streaming error response is sent as data |
| DeepSeek, NanoGPT, Groq | no shape for an error inside a stream found |

`serverErrorMessage` counts a non-empty string or a non-empty `message`; another non-empty object only without `choices`. Null, empty, false, numbers and arrays are not errors. That is narrower than OpenAI's own client. No documented service was found that sends a filled `error` with a normal chunk. An error beside text keeps that text.

## Decisions

MC-16880 to MC-16883 in `Agents/mc/streamerr.md`.

## Size

ESTIMATE: about 150 lines of code without tests, one stage. Overlap: #3021 + #3022 (claudebg) edits `anthropic.ts`, `claudeRounds.ts` and `request.ts`; none of them needs an edit here.
