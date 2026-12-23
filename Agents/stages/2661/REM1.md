DONE (remediation round 1, Gate 2 r1 EDITORIAL)

## Dispositions
- G2-E1: fixed. `openAI/chatStreamJoin.test.ts` header no longer lists T31.
- G2-E2: fixed. T32 (chatStreamJoin.test.ts): the driver takes a factory; the test runs one write and one write per line, and compares flush emissions, flush extractJSON calls and write emissions with `frozenOpenAIChatStreamTransform`, besides the fixed zeros. This is also the non-blocking suggestion. T27 (geminiStreamJoin.test.ts): save count at 'one' and 'line' compared with `frozenGeminiStreamTransform` fed the same writes, in addition to the existing assertions.
- G2-E3: the `halted` comment in `geminiStreamTransform.ts` now names the blank line while a line is held. The `line === '\r'` branch in `readGeminiLine` is unchanged: the reviewer named no fix, and the brief says to follow the stated fix only.
- G2-E4: rewrapped the `chatStreamLineSyntax.test.ts` header and the `replayGeminiStream` doc in `nativeReply/streamReplay.ts`.

## Reproducer or guard
T32 and T27 are listed as guards in their headers and compare against the frozen copy of base, so the widened rows are compatibility guards, not reproducers. They pass on base by construction. Scratch mutants (restored with cmp):
- Gemini flush passes `onSignature` (M23): T27 fails.
- Chat flush also calls `emitDone` (M28): T32 fails with "expected 1 to be +0".

## Verification
- `NODE_OPTIONS=--no-experimental-webstorage npx vitest run src/ts/process/request src/ts/nativeReply`: 99 files, 2101 tests passed. This covers every touched suite, streamReplayJoinParity, streamReplayParity and streamTransformEquivalence.
- `NODE_OPTIONS="--no-experimental-webstorage --max-old-space-size=8192" pnpm check`: COMPLETED 12421 FILES 0 ERRORS 9 WARNINGS.
- Line endings: no CR in the files I touched. `frozenStreamReadersPre2661.ts` untouched. No git writes.
