# #2661 sizing packet

Tier 2, critical contract: `streamReplay` is a persisted-read path (stored native-reply stream records are replayed through these parsers). Gate 1 and Gate 2 by `opus-reviewer`. Branch `claude/sse2661`, worktree `.claude/worktrees/sse2661`, base origin/main 1a581ccc3. MC block 15530..15539 (MC-15530 used).

## Requirement (MC-15530, product ruling)

See `Agents/mc/sse2661.md`. In short:
1. Chat (`openAIChatStreamTransform`, `applyLine`) and Gemini (`applyGeminiLine`): a `data:` line is applied as soon as its payload parses, alone or joined (newline) with the earlier unparsed `data:` lines of the same event; a blank line drops the leftover.
2. Gemini: a held line that still fails when the next `data:` line is joined halts the stream, as today's "malformed line halts".
3. Bare CR is a line end; a CR at the end of a read is held back or marked so a following LF is skipped.
4. Replay parity: identical results for every record with no bare CR and no multi-line event.
5. `responsesStreamTransform` splits events on any line end. `replayGeminiStream` splits at bare-CR line ends.

## Background (not spec)

- MC-14897 (product ruling, #2632): current chat/Gemini line syntax (optional space after `data:`, one trailing CR stripped, exactly `data:` is not a data line). Its "LF stays the only line end" is replaced by MC-15530.
- MC-14898 (scope cut): deferred these parts to #2661.
- MC-14896 (product ruling): MCP `connectSSE` splitter (CR at chunk end waits, data lines joined). A possible reuse point, not a mandate.
- #2632 Gate 1 (t1sec) rejected a naive event-aware rewrite: usage lost on a stream that ends without a blank line, line-delimited streams broken. Mutants M14a/b (bare CR as commit point) survived as out of scope there; `Agents/stages/2470/STAGE_HANDOFF.md` has the record.

## Mechanism sites (to reopen)

- `src/ts/process/request/openAI/chatStreamTransform.ts`
- `src/ts/process/request/geminiStreamTransform.ts` (`applyGeminiLine`, `replayGeminiStream`)
- `src/ts/process/request/openAI/responsesStreamTransform.ts`
- `src/ts/nativeReply/streamReplay.ts` and `src/ts/nativeReply/blob.ts` (replay of stored records)
- MCP splitter for MC-14896 (locate under `src/ts/process/mcp/`)

## Existing tests to keep green or extend

`streamReplayParity.test.ts`, `streamReplayLineSyntax.test.ts`, `chatStreamLineSyntax.test.ts`, `chatStreamFinishReason.test.ts`, `nativeReplyProviderStreams.test.ts`, `nativeReplyStreamGrant.test.ts`, `src/ts/nativeReply/tests/streamReplay*.test.ts`, the stream-transform equivalence corpus (`streamTransformEquivalence`).

## Product questions

None known; the designer lists any it finds under Open items.
