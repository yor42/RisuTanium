# STAGE_HANDOFF: fix-1379 (Bedrock Claude streaming)

- Ticket: yor42/RisuTanium#1379. Branch `claude/fix-1379`. PR closing keyword: `Closes #1379`.
- Size: Tier 1 (one mechanism: a binary-frame decoder in front of the existing Anthropic stream reader). No persisted format, no critical contract; Gate 2 by a fresh native Sonnet reviewer.

## Premise check (current origin/main)
`src/ts/process/request/anthropic.ts` Bedrock branch had `const stream = false;   // todo?`, so the `invoke` endpoint and a whole-body `globalFetch` were always used. Confirmed. Bedrock models carry no `hasStreaming` flag; streaming follows `db.useStreaming` like every other format. `formatOwnsReply` already refuses `AWSBedrockClaude`, so the native-reply grant is cleared and no raw Bedrock bytes are ever recorded or replayed with the Anthropic text reader.

## Decisions
- Streaming uses `invoke-with-response-stream` with `accept: application/vnd.amazon.eventstream`, both signed with SigV4 as before.
- New `awsEventStream.ts`: frame decoder (prelude and message CRC32 checked; a bad frame throws, which errors the stream) plus `bedrockFrameEventJson` (a `chunk` frame holds `{"bytes": base64(Anthropic event JSON)}`; an exception frame becomes an Anthropic `error` event so the reader reports it as `Error:<message>`).
- `createAnthropicStreamReader` takes `eventStreamFrames`; `reset()` also drops a partial frame, so the overload retry restarts clean. `requestClaudeHTTP` gained one optional flag and otherwise reuses its loop (abort, retry, usage).
- Bedrock `exception` frames do not trigger overload retry unless their message contains "overload" (the reader's existing rule). Not changed.
- Body interceptors: the streaming path runs `anthropic_streaming` on the already signed body, as the non-stream path runs `anthropic_bedrock`; a user interceptor that edits the body breaks the SigV4 signature in either path (existing behavior, unchanged).

## Changed files
`src/ts/process/request/anthropic.ts`, `anthropicStreamRead.ts`, new `awsEventStream.ts`, new `bedrockStream.test.ts`. No `en.ts` keys, no locale changes.

## Evidence
- `bedrockStream.test.ts`: 13 tests (frames built with valid CRCs in the producer's header shape; read sizes 1, 3, 7, 64 and whole; Korean/emoji; exception frame; corrupt frame; failed head; usage once; non-stream still `invoke`). With the change mutated back to `stream = false`, 10 of 11 original tests fail (red before green).
- Related suites (anthropicStream, nativeReplyProviderStreams, usage*, stream*, localeParity, fieldRegistry, areaParts, StudioPresetAdvancedForm.provider): 17 files, 758 tests pass.
- svelte-check (8 GB heap): 0 errors.
- Mocked transport only; no real AWS call was made.

## Gate 2 (fresh Sonnet adversarial-reviewer, report: %TEMP%isu-b715eportsix-1379-gate2.md)
- Verdict [REJECT] on F1 (Bedrock + tools would now stream and lose tool_use). Arbitrated by the orchestrator against source: the tool loop the reviewer cited (anthropic.ts `hasToolUse`, in `requestClaudeHTTP`'s non-stream path) is never reached by the Bedrock branch, which returns text-only at its own `return` before it. A Bedrock `tool_use` reply was dropped before this change too, so streaming changes nothing for tools. Not fixed; no guard added.
- F2 (editorial): overload-retry decoder reset and abort tests added. Mutating `frames?.reset()` out of the reader's `reset()` now fails the retry test. 13 tests in bedrockStream.test.ts.
- Gate 2 stands as: the one substantive finding is disputed with source evidence, the editorial finding fixed. Lane A may send it to a fresh opus-reviewer if it wants the dispute independently arbitrated.

## Device rows owed
None required by the issue. Optional (maintainer's own AWS key): a Bedrock Claude reply streams on Note 9 / Tab S9 and stops on Stop.

## Leftovers
None.
