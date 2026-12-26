STATUS: PARTIAL

# #2385 engine half (plan steps 1 to 4), worker c1

## Summary
Steps 1 to 4 are implemented and their tests passed. Three T10 mutants and one final combined run remain. No mutant is applied: all five sources match their pre-mutant checksums, and no process of this worker is running.

## Files (worktree C:/Projects/RisuTanium/.claude/worktrees/vnemotion)
Edited: src/ts/process/transformers.ts (L1 to L6); assistants/assistantRead.ts (status names and default state moved here, ASSISTANT_EMOTION_METHODS, readEmotionMethod, view.emotionMethod); assistantModel.ts (re-exports, record key, header); assistantStore.ts (setAssistantEmotionMethod, duplicate); tests/assistantModel.test.ts (T4); tests/assistantStore.svelte.test.ts (T5, T6).
New: src/ts/process/transformers.extractorLoad.test.ts; assistants/assistantEmotion.ts, assistantEmotionPick.ts; tests/assistantEmotion.test.ts, assistantEmotionPick.test.ts, assistantEmotionModel.svelte.test.ts (T12), assistantEmotionNodeLoad.test.ts.
Pre-existing untracked Agents/mc/vnemotion.md and Agents/stages/2385/ were not touched.

## Base-red evidence (loader tests against UNCHANGED transformers.ts)
Log: vnemotion/c1-loader-base.log. Copy of the base source: vnemotion/c1-transformers.base.ts. Result: 11 failed, 2 passed (13).
- T1: expected 2 to be 1
- T2: expected 'failed' to be 'done'
- T25: expected 1 to be +0
- T26a: expected +0 to be 1; T26b: ['failed','failed','done']; T26c: expected 2 to be 1; T26d and T26e: ['failed','done']
- T27a, b, c: expected 'failed' to be 'done'
- T3 and T24 passed (guards).

## Test runs so far (all through lightrun, --maxWorkers=2)
- extractorLoad + tests/{embeddingBatch,embeddingDefault,embeddingRecipe,inFlightWork}.units: 5 files, 111 passed.
- assistantEmotion + assistantModel + assistantStore.svelte: 3 files, 69 passed.
- assistantEmotionModel + assistantEmotionPick + assistantEmotionNodeLoad: 3 files, 20 passed.
pnpm check / tsc: NOT RUN (forbidden by RULES.md).

## Mutants (each: applied, only the named test file run, restored)
Script: vnemotion/c1-mutants.py (arguments = mutant names; set PYTHONIOENCODING=utf-8). Logs: vnemotion/c1-mutants/<name>.log; summaries c1-mutants.txt, c1-mutants2.txt, c1-mutants3.txt. Pre-mutant checksums: c1-sha-before.txt.

All KILLED, with the failing assertion:
| Mutant | Test | Assertion |
|---|---|---|
| L-record-after-load | T1 | expected 2 to be 1 |
| L-dispose-at-once | T25, T26, T27 | expected 1 to be +0; ['failed','done'] |
| L-dispose-when-load-arrives | T2, T24, T25 file (T2, T24, T26, others) | expected 'failed' to be 'done' (see log) |
| L-release-after-first-user | T25 | expected 1 to be +0 |
| L-uses-after-load | T26c | expected 2 to be 1 |
| L-only-current-record | T26b, c, e | expected 2 to be 1 |
| L-wait-for-other-load | T2, T26d | expected 'pending' to be 'done' |
| L-never-release | T3, T25, T26, T27c | expected +0 to be 1 |
| L-keep-failed-record | T3, T27b | expected 'failed' to be 'done' |
| L-dispose-error-reaches-caller | T27c | expected 'failed' to be 'done' |
| L-load-before-dispose | T3 | expected 1 to be +0 |
| L-release-idle-only-on-new-load | T26e | expected +0 to be 1 |
| tail-before-removal | T8 | tail holds the CANARY text, expected 'Visible part.' |
| skip-thoughtRegion | T8 | tail holds the CANARY text, expected 'Glad to help.' |
| unknown-method-returned | T4 | expected 'later' to be 'off' |
| setter-rebuilds | T5 | record lost its keys (deep equal) |
| duplicate-copies-any | T5 | deep equal, extra key on the copy |
| hypa-auto | T11 | {failed, device} instead of the pick |
| requestChatData | T12 | replacer called 1 time; 4 requests instead of 1 |
| no-suppress-model | T12 | ['openai_basic'] to equal [] |
| no-suppress-decision | T13 | expected false to be true |
| noJsonSchema | T12 | undefined instead of the enum |
| drop-schema | T12 | undefined instead of the enum |
| parseEmotionAnswer-matcher | T9 | expected null to be 'Very Happy' |
| first-of-several | T9 | expected 'happy' to be null |
| shouldNotify-called | T13 | expected false to be true |
| static-import-request / -embedding / -globalApi / -decision | T14 | load count 1 instead of 0 |
| no-timeout | T10 | {done:false} instead of done with none |
| error-escapes | T10 | Error: boom |
| late-every-method | T10 | onLateFailure called for model/decision |

Note: two runs were interrupted by this worker's own timeouts/stop while a mutant was applied (first-of-several, late-ignores-abort). Each time the line was restored by hand and the checksums then matched. first-of-several was rerun fully.

## Not done
1. Mutants late-ignores-abort, adapter-for-single-label, tail-checked-first (all T10) have no result.
2. Line endings: the new files are LF except assistantEmotionModel.svelte.test.ts (CRLF); neighbouring files are CRLF. Convert the other six new files to CRLF.
3. A final combined run after that.
4. A last look for debug output (none added knowingly).

## Exact next step
cd worktree; run in background:
`PYTHONIOENCODING=utf-8 python -u %TEMP%/risu-b715/vnemotion/c1-mutants.py late-ignores-abort adapter-for-single-label tail-checked-first`
then `sha256sum -c .../vnemotion/c1-sha-before.txt`. The script restores in a `finally`, which a kill skips: check the checksums after any interruption. Then convert line endings and run through lightrun: extractorLoad, the four units tests, and the six assistants test files.

## AMENDMENT REQUESTED
src/ts/process/mcp/folder/tests/folderGrants.test.ts (test T6e) builds an AssistantView literal by hand. Plan step 2 makes `emotionMethod` a required member of AssistantView, so svelte-check (tsconfig includes src/**/*.ts) should report a missing property there (inferred, not run). Smallest correction: add `emotionMethod: 'off'` to that literal. The file is not in this worker's list. No other hand-built AssistantView literal was found by grep for the member sequence; `pnpm check` in CI is the real proof.

## Deviations and open points
- Loader: the vectors are still `subarray` views of the result, as before; "copied out" is read as "collected before the use is given back".
- assistantEmotionPick imports `emotionClassifierSchema` statically from the pure `emotionClassifier` leaf; `interceptorSuppression` is imported dynamically in the adapters, as the plan says.
- `emotionClassifierInput` lives in emotionClassifier.ts and `thoughtRegion` in utility/speech/segmenterProjection.ts (imported only, not edited).
- T7 (assistantsDirty) belongs to another worker.
- Not provable here: the real embedding model, ONNX runtime or decision service.
