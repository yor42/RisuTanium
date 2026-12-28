[EDITORIAL]
c97489769f5d11abfd2f3fb09f8648957aa54a59

# Check of the fixes after Gate 2, part 2 of #2461

## Summary
- Items 2 to 5 are done. Item 1 is done but loose in one case. Item 6: two texts are true, `cardsFull` is true only with the Iris switch on.
- Two EDITORIAL findings, neither blocks. All three core-rule questions get a no.
- svelte-check was not run (brief). The five CI errors are fixed by reading; the CI run on this commit has to show it.

## Answers
| # | Item | Answer |
|---|---|---|
| 1 | E1 help text | done, with finding F1 |
| 2 | E2 tests run the real wiring and can fail | done |
| 3 | E3 option removed | done |
| 4 | closed-list guard | done |
| 5 | five type errors, no casts | done (read, not type-checked) |
| 6 | three schedule texts | `cardAppDataNote` and `cardAppDataReadingOff` true; `cardsFull` see F2 |

## Findings

### F1 EDITORIAL, fix-in-this-PR: "auto-approve" in the help text covers more than the code does
- `assistantReadsAppDataHelp` now ends "you apply each one yourself, unless you turned on auto-approve or let a schedule make changes".
- Suggestion cards apply by themselves only with "Auto-approve everything": `utilityConversation.svelte.ts` calls `autoApplyTurnCards` only when `effectiveAutoApprove(...) === 'everything'`.
- With "Auto-approve file changes" on, the user still presses Apply on each card, and the sentence reads as if not.
- Loss: none. Likelihood: occasional.
- Smallest correction (8 locales): "unless you chose \"Auto-approve everything\" or let a schedule make changes".
- The press and schedule cases are true.

### F2 EDITORIAL, fix-in-this-PR: `cardsFull` points to rows that are hidden while the Iris switch is off
- Text: "You can raise the limits in Settings, under \"Input & accessibility\"."
- `acc.irisLimits` and `acc.irisHigherLimits` both have `condition: ctx.db.irisEnabled === true` (`accessibilitySettingsData.ts`). The assistant chats and schedules that read these limits do not need that switch.
- State: Iris switch off, a reply hits the suggestion limit. The user opens the page and finds no limit rows. Loss: none. fix1.md already lists this as an open item.
- The old text ("in the Iris settings") was no better, so this is not a regression.
- Smallest correction: add "when the Iris assistant is on" to the sentence.
- The page label matches `settingsShellPageInput`, and only the count limits set `full` (a byte-size refusal does not), so raising a limit does help.

## Evidence

### Item 2
- The new cases use the real runner, loop, gate, apply and writers (the file's existing harness). The fakes are the model, lock and toast, as before.
- Baseline on a `git archive` copy of the commit: `runCardApply.test.ts` and `advertisedForAppData.test.ts`, 43 passed, exit 0.
- Mutant "switch turned off during the run" (snapshot ignores `read.appData`): 1 failed, 29 passed. The failing case is the new switch-off case, on the missing "Not allowed in this scheduled run".
- Mutant "missing module load" (`acquireModule` call replaced): 1 failed, 29 passed. The new module case got `pending/failed` instead of `decided/applied`.
- The put-back, non-persisted-history and private-in-write-step cases were read, not mutated by me.

### Item 3
- `git grep` over `src` at the commit: no caller passes an argument to `hybridIrisTools`.
- A run's definitions come from `appData.definitions(scope.tools)` in `buildLoop`. T21 repeats that mapping (`unattendedText`, `unattendedSchema`) over `hybridIrisTools()`; it does not call the production function.
- The production mapping is covered by "the advertised tools expect no person to answer" in `runCardApply.test.ts`, which reads what the provider was sent.

### Item 4
- On main: `found` is exactly the engine, `registered` exactly the engine.
- Now: `found` is exactly six named files (engine, loop, four switch carriers), compared after sorting; the four carriers must not call `advertisedFor`, `assembleRunScope` or `buildTurnScope`; `registered` is exactly engine and loop.
- The loop's flag is pinned to loaded app data, `auth.appData === true` and `!serverFolder`, with exactly two `appData:` values and no literal that offers tools.
- The one loosening against main is that the five added files may now hold an `appData:` key, which the feature needs.
- My mutants: dropping `!serverFolder` fails the guard; an `appData: true` plus a tool-scope call added to `scheduleState.ts` fails it, naming that file.

### Item 5
- CI run 52315215603 log: `irisUnattendedTools.svelte.test.ts:75`, `runCardApply.test.ts:74` and `:126`, `runCommandsStateFile.test.ts:256` and `:259`. These are the five.
- Fixes: real arguments to `clearConversationGrants`, a string from `getVisitId`, `presetId` removed (`RunInput` has no such member). No cast or `any` was added for them.
- The new test cases contain casts of their own for fixtures. They are not error suppressions for these five, but no type check has covered them.

### Item 6
- `cardAppDataNote`: "that character closes" now belongs to the move to the trash only. The apply behaviour was accepted by Gate 2 and is unchanged by this commit.
- `cardAppDataReadingOff`: shown when the card's `appData` is on and the assistant's `readsAppData` is not true. `loadAppData` then returns null, so the run gets no app reads and no suggestion tools. True.

## Non-blocking, older than this commit
- The same help paragraph says the assistant asks before reading other and private characters. The attended run hands the asker `autoApproved` under "Auto-approve everything", and a schedule refuses rather than asks. I did not trace the asker, so this is INFERRED. Not part of E1.

## Scratch and limits
- Scratch: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/irisched/scratch/g2fix` (source copy and logs) and `scratch/ci-g2fix.log`. The node_modules junction is removed; the real `node_modules` is intact.
- Not run: svelte-check, `localeParity`, full suite, the app.
- The repository was not changed by me. The worktree HEAD had moved to `2add00348` (not mine) by the end; everything above was read from `c97489769`. `irisCardSink.ts` still shows modified, as before.
