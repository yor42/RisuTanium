STATUS: IMPLEMENTED, NOT REVIEWED (no git writes made)

## Summary
All six stages are implemented in /home/yor42/Projects/RisuTanium/.claude/worktrees/sse2661. `sseEvents.ts` and `blob.ts` are untouched (diff against 1a581ccc3 is empty).
Final runs: `src/ts/process/request`, `src/ts/nativeReply` and `src/ts/process/mcp` together gave 277 files and 6652 tests, all passed. `pnpm check` gave 0 errors and 9 warnings, all existing.
Local runs used NODE_OPTIONS=--no-experimental-webstorage. `pnpm check` needed `--max-old-space-size=8192` added: the first run died with a Node out-of-memory abort (exit 134).

## Changed files
Application:
- src/ts/process/request/streamLines.ts (new): `lastLineEnd`, `LINE_END`.
- src/ts/process/request/openAI/chatStreamTransform.ts:
  - Held list of unparsed payloads.
  - `emitDone` now reports `[DONE]` and the callers emit (S2 option a).
  - Flush commits a CR-terminated carry, gated on `doneSnap === null`, with no emission.
- src/ts/process/request/geminiStreamTransform.ts:
  - `applyGeminiLine` is replaced by `classifyGeminiLine` and `applyGeminiData`. It had no other users, and no test imported it.
  - New `readGeminiLine` (one held line, join, halt rules).
  - Transform and flush follow S3.
  - Added the `GeminiStreamData` type; no `any`.
- src/ts/nativeReply/streamReplay.ts: Gemini writes split at LF and at bare CR; doc updated.
- src/ts/process/request/openAI/responsesStreamTransform.ts: events come from `takeSseEvents`.

New tests:
- src/ts/process/request/streamLines.test.ts
- src/ts/process/request/openAI/chatStreamJoin.test.ts
- src/ts/process/request/geminiStreamJoin.test.ts
- src/ts/process/request/openAI/responsesStreamLineEnds.test.ts
- src/ts/process/request/tests/frozenStreamReadersPre2661.ts. The functions are copied from `git show 1a581ccc3:<path>` with renames only. It imports only unchanged helpers: `extractJSON`, the usage parsers, `finishReasonOf`, `extractResponsesTextWith`, `extractResponsesFunctionCalls`, `initGeminiStreamState`.
- src/ts/process/request/streamReplayJoinParity.test.ts

Extended tests:
- streamReplayLineSyntax.test.ts: bare CR, multi-line, T9, T10, T16, T26 and N1 rows.
- streamReplayParity.test.ts: `perLineChunks` also cuts at a bare CR; new Responses and Gemini rows.
- nativeReply/tests/streamReplay.test.ts: three T7 rows.
- chatStreamLineSyntax.test.ts and geminiStreamLineSyntax.test.ts: header comments only.

Comments: `applyLine`'s "LF stays the only line end", the chat transform docstring (narrowed to I10) and the replay doc are corrected.

## Red/green
Method: only my four source files were swapped for `git show 1a581ccc3:<path>` (copies kept in scratch). The new and extended tests ran, then my versions were restored. The restore was checked by diff. No git stash was used.
Log: scratchpad/sse2661/logs/red.txt. At base, 34 tests failed and 79 passed. Every failure is an assertion on the intended defect, not an import error. Only `streamLines.test.ts` imports the new module, and it was not part of the base run.

| id | at 1a581ccc3 | after |
|---|---|---|
| T1, T1b, T5, T12, T14, T15, T19 (chat) | FAIL | pass |
| T21c (chat, CR row) | FAIL | pass |
| T6, T7, T7b, A9, T13, T14, T15, T20, T26, N1 (Gemini, live) | FAIL | pass |
| T12/T13, T1/T7, T1b/T7b, T5/T6, T16, T26, N1 (replay rows) | FAIL | pass |
| T17 (Responses bare CR and mixed), plus the new parity rows (bare CR, mixed, two-line JSON) | FAIL | pass |
| T31 (three new T7 rows) | FAIL | pass |
| T2, T3, T3b, T4, T8, T9, T10, T17b, T18, T21a, T21b, T24 (x3), T27, T28, T32, T21c LF row | pass | pass (guards) |

T32 includes the recording-controller flush. T24 is one differential test per kind. It passes at base by construction (the oracle is the base code). Its non-vacuous class counts are asserted (at least 50 per class).

## Mutants
Each was applied temporarily and the touched file was restored. The test set was the new and extended suites plus `streamTransformCost`, `streamTransformEquivalence` and both line-syntax files. Logs: scratchpad/sse2661/logs/mutants.txt and mut-*.json. Script: scratchpad/sse2661/mutants.py. No mutant survived.

| mutant | killed by |
|---|---|
| M1 | T12, T1 CRLF, T7 rows (9 failures) |
| M2 | T14 chat, T1, T5, T7 CRLF row |
| M3 | T13, T7, T6, T20 |
| M4 | T14 Gemini, T7, T6, T24 gemini |
| M5 | T16 |
| M6 | T17, parity Responses rows |
| M7 | T17b and T24 responses (re-run after fixing the T17b fixture) |
| M8 | T1, T5, T7 rows, replay rows |
| M9 | T2 |
| M10 | T3, T3b |
| M11 | T3b |
| M12 | T4 |
| M14 | T7, T7b, T6, A9 |
| M15a | T8, parity row "malformed complete line" |
| M15b | T9, replay T9/T10 |
| M16 | T10, T21b, T16, T24 |
| M17 | A9, T24, streamTransformEquivalence rows (38 failures) |
| M18 | T7b, A9, T8, T24 |
| M19 | T1b |
| M20 | T19, T26, T21c |
| M21 | T21a |
| M21b | T21c CR row |
| M22 | T20, T26 |
| M23 | T27 |
| M24 | T21b |
| M27 (chat and Gemini each) | T28 |
| M28 | T32 (recording controller) |
| M29 | `streamTransformCost` "each byte is decoded once" |
| M30 | T1 CRLF, T5, T14, T7 CRLF row |
| M-crlf2 (chat and Gemini each) | T1, T5, T14, T15, T7 |
| M-gemthrow | T24 gemini |
| M-chatpartial | T24 chat, T7 "error chunk after text", the equivalence row i |

## Deviations and notes
- `applyGeminiLine` is gone, replaced as S3 describes; the oracle holds its frozen copy.
- Tests drive the transformers through a captured `Transformer` (a small `TransformStream` subclass wrapper), so reads, the flush and the controller are visible. T21c and T21a "one write" use one transform read, equal to the one-write replay.
- T21c's LF and CR rows share one test, so the CR failure at base is the red evidence; the LF row passes at base.
- T24 compares full emission sequences for chat and Gemini. For Responses it compares the last emission and the usage, as planned. It compares Gemini signatures by content with ids normalised.
- T7 and T8 to T10 (Gemini live) use per-line and per-byte partitions only. A one-write read halts before it emits anything, which is the existing behaviour and is why replay feeds per line.
- T27 asserts one save at one write, and that the saved id is the one in the last emission. It asserts the oracle's per-partition count equality only indirectly, through T24 (`saved` is compared for Gemini).
- Initial T17b fixture bug: the second data line was missing its `data:` prefix on the continuation lines, so it never exercised the join. I fixed it, and the test now also asserts the oracle sees the call (`__tool_calls` contains c1). M7 is killed by it after the fix.
- No amendment requests. No other files written. Agents/Workflow-State.json (an existing modification in the main checkout) was not touched.
