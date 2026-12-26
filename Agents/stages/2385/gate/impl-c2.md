STATUS: AMENDMENT REQUESTED (one test literal outside my file list; everything else done)

# #2385 implementation, worker c2 (engine leftovers and screen half)

## Summary
Plan stages 3 to 5 (except the seven locales) and the engine leftovers are done. One named-file run: 27 files, 444 tests, 443 passed, 1 failed, and that failure is the amendment below. localeParity was not run (red until the translator). pnpm check, tsc, build and any on-screen or device check were NOT run.

## AMENDMENT REQUESTED
`src/ts/manager/assistantImageText.test.ts`, test "exact text per image reason", asserts the old `stateLimit` literal.
- Failure: `expected 'An assistant can have up to 16 status and emotion images...' ` against `'An assistant can have up to 16 status images. Remove one to add another.'`
- Cause: the plan's stage 5 changes `stateLimit`. The other two tests naming `stateLimit` go through `language` and pass or are unaffected (not run: ManagerAssistantFromCharacter.svelte.test.ts, assistantFromCharacterText.test.ts).
- Smallest correction: in that one literal, replace "status images" with "status and emotion images". Without it PR CI is red.

## Files
Worktree C:/Projects/RisuTanium/.claude/worktrees/vnemotion.
- New: src/lib/SideChat/sideChatEmotion.svelte.ts, src/lib/SideChat/tests/sideChatEmotion.svelte.test.ts, src/ts/manager/assistantEmotionName.ts, assistantEmotionName.test.ts, src/lib/Manager/tests/ManagerAssistantEmotion.svelte.test.ts
- Edited: src/lib/SideChat/SideChatNovel.svelte, tests/SideChatNovel.svelte.test.ts (T16, T17, T23; T28 and T29 unchanged and green), src/lib/Manager/ManagerAssistantStatusImages.svelte (row markup moved into a `row` snippet, new emotion block), ManagerAssistantDetail.svelte, ManagerDuplicateDialog.svelte, ManagerAssistants.svelte.test.ts (T22), src/lang/en.ts (plan keys and the changed stateLimit), src/ts/storage/tests/assistantsDirty.svelte.test.ts (T7), src/ts/process/mcp/folder/tests/folderGrants.test.ts (`emotionMethod: 'off'` only)
- Line endings: all 27 changed or new files under src are CRLF. The engine files converted from LF hash the same as before once CR is removed (checked for assistantEmotion.ts and assistantEmotionPick.ts). No engine source logic changed.
- Untouched pre-existing: Agents/mc/vnemotion.md, Agents/stages/2385/, speech/**, fastForward/**, codec/**, index.svelte.ts.

## Test commands
All through `node .../laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`, one at a time.
- Final combined (log c2-final.log): transformers.extractorLoad, transformers.modelHost, embeddingBatch/embeddingDefault/embeddingRecipe/inFlightWork .units, assistantEmotion*, assistantModel, assistantStore.svelte, assistantsDirty, folderGrants, sideChatEmotion.svelte, SideChatNovel, assistantEmotionName, ManagerAssistantEmotion.svelte, ManagerAssistants.svelte.test, ManagerAssistantImages, managerParts, emotionClassifier, emotionDecision (includes emotionDecisionSend), assistantImageText. Result: 1 failed | 26 passed files; 1 failed | 443 passed tests.
- After that, one small change in ManagerAssistantStatusImages.svelte (method options moved to a typed const): ManagerAssistantEmotion.svelte, ManagerAssistantImages, managerParts: 3 files, 34 passed (c2-final2.log).
- `git diff --check`: no output. The `console.log` lines in the transformers.ts diff are pre-existing (5 before, 5 after).

## Mutants (each applied, only the named file run, restored; restore proven by checksum)
Scripts: c1-mutants.py (T10 rows; c2-mutants-t10.txt), c2-mutants.py (c2-mutants.txt, c2-mutants2.txt; per-run logs in c2-mutants/). Both ended with the sources restored.

| Mutant | Test file | Failing assertion |
|---|---|---|
| late-ignores-abort | assistantEmotionPick (T10) | late failure of an aborted pick: expected not called, called 1 time |
| adapter-for-single-label | same | expected {kind:'none'} to equal {kind:'pick',name:'happy'} |
| tail-checked-first | same | same |
| no abort and no isCurrent | sideChatEmotion | expected false to be true; 'joy' to be null |
| abort on detach | sideChatEmotion / SideChatNovel | expected true to be false / done image instead of emotion |
| toast with no view | sideChatEmotion | expected [1] to equal [] |
| mark told with no view | sideChatEmotion | expected [] to equal [1] |
| late failure without isCurrent | sideChatEmotion | expected [1] to equal [] |
| ignore turn id | SideChatNovel / sideChatEmotion | emotion image instead of done / 'joy' to be null |
| drop done status | SideChatNovel | emotion image instead of thinking. SURVIVED first; killed after adding the preparing-send test |
| one pick per page | SideChatNovel (T23) | done image instead of the first chat's emotion |
| clear map on detach / on cancel | SideChatNovel | done image instead of the emotion |
| subscribe from the layer | SideChatNovel (T17) | expected 1 emotion request to be 0 |
| pick lives with the view (stand-in for component state: map cleared on attach) | SideChatNovel | done image instead of the emotion |
| ignore method in sideChatEmotionFor | SideChatNovel | emotion image instead of done |
| case-sensitive names | assistantEmotionName | {ok:true,'Done'} instead of refused 'status' |
| chooser before limit | ManagerAssistantEmotion | chooser called 1 time |
| composing Enter adds | ManagerAssistantEmotion | chooser called 1 time |
| no focus after remove | ManagerAssistantEmotion | activeElement is body |
| duplicate line always (T22) | ManagerAssistants | dialog contains "The same emotion method" |

The other plan-table mutants are in impl-c1.md (all killed).

## Deviations and choices
- The fixed status rows and the emotion rows are now rendered from two lists; extra stored names that used to follow in one list now sit under the "Emotion images" heading (as the plan's order says).
- The stored-emotion list, the needs-image line and the no-key line use existing data-part names (manager-section, manager-assistant-images-help, manager-field, manager-alert); no new part name.
- The no-key check is OtherBotSettings' own (slotConnection + connectionHasKey).
- The add form clears the field only if the text is unchanged since the press.
- sideChatEmotion.svelte.test.ts also holds the direct turn-id and assistant-id cases.
- assistantEmotionName.test.ts mocks the parser module: without it the real page stores raise an unhandled effect error in the run.
- The plan premise that a turn id is never reused was checked: Continue appends new ids.

## Open points
- 360 px layout and keyboard use were built for (wrapping row, min-h-11, labels) but checked only in jsdom; no rendering at phone width.
- Real model, real decision service and the plan's Note 9 run are not done.
- Translator: new keys in en.ts (utility.manager.images.emotion*, utility.manager.duplicateKeepsEmotion, errors.emotionModelFailed, errors.emotionDeviceFailed) and the changed stateLimit; localeParity is red until then.
