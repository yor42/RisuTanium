[EDITORIAL]

# Gate 1, round 1: L48 of #3058, plan r1

Tested snapshot: worktree schedsum at 3ca9caa49, clean, no code changed. Everything here is source reading; no test, build or pnpm was run. S, U and K as in the plan.

## Summary

- The mechanism is correct. A summary before the run's own message, one guarded synchronous store, and one attempt counter hold against the source. No path loses or changes a message, replaces a newer summary, or leaves the run stuck.
- Seven EDITORIAL corrections to the plan text and the test list, none about the mechanism. E1 to E4 must be in the plan before coding, because the coder would otherwise build or test the wrong thing.
- Q1: both answers can be built. "Yes" costs more than the "one line and one test" the plan states (E4); the maintainer should see that with the question.

## Findings

**E1. EDITORIAL, fix-in-this-PR. A refused store skips the day's count.** Section 3 says that after a false answer of `storeRunSummary` "the run goes on to step 4.6". Step 4.5 is where the summary's tokens are noted, and steps 6 and 7 settle with 0 tokens. Built as written, a paid summary that was not stored is missing from the day.
- Steps: another writer changes `compaction` or a covered turn while the run is live. I found none that a user can reach (see Evidence 5), so this is rare. Loss: one request missing from the day's tokens.
- Close: the sentence names step 5, and the second half of T16 asserts the day's tokens.

**E2. EDITORIAL, fix-in-this-PR. T16 does not kill "`reloadOpenConversation` left out".** `appendMessage` reloads the open view, and `produce` does so again after the reply. A run that ends `done` therefore hides the missing reload. It shows only when the run ends between the store and the message. Then the open view keeps the old summary point, and the next typed send can pay for a second summary.
- Close: T16 has a case with the chat open that ends there (the day's limit of T9, or the Stop of T7) and compares view and store.

**E3. EDITORIAL, fix-in-this-PR. Three rows of the end table have no test.**
- "At 80%, a summary would free less than 20%, prompt under the window": message, reply, `done`. This is new behavior in normal use, since the base skips it. T13 covers only the pure function. A mutant in `staticReason` that turns `send` at 80% into a skip survives: the existing checklist test in `runNotes.test.ts` is over the window, not between 80% and 100%. This case is a real R test.
- "The summary itself reaches the chat's token cap": `skipped` `conversation-cap`, summary kept, tokens once.
- Tokens of failed summary tries. T4 leaves out `usage`, and T5 asserts only the sleep. Assert the day's tokens when a failed try reported usage. The plan should also say that the "local list" of the sink is one list per try; one list for all tries would count the first try twice.

**E4. EDITORIAL, fix-in-this-PR. Q1 = yes needs more than the plan says.**
- `requestSummary` "builds exactly today's arguments" and has no parameter for the length, so the cap has no place to go. Give it `maxTokens`, passed by both callers. That works for both answers.
- `cut` depends on `finishReason`. Claude, Gemini, OpenAI chat and the Responses API set it (also `max_output_tokens` for an incomplete Responses reply). In `request.ts` the Cohere, Ollama, Kobold and Ooba results carry none, and all four are in `UTILITY_FORMATS`; a plugin model's result has none either.
- With "no" (up to 8,192) the remaining gap is the one a normal send has today, and the plan lists it. With "yes" and the starting value of 1,000, a long chat on those providers would often store a summary that stops in the middle, as if it were complete. The old messages stay, but the model no longer gets what is missing.
- Close: the parameter is in the plan, and Q1 names this consequence. If the answer is "yes", the plan adds a rule for providers that report no reason, for example refusing a summary whose reported output reached the limit, with a test.

**E5. EDITORIAL, known-limitation. "The first run that comes due while the app is open summarizes the chat" is not always true.** Steps: Android, background runs keep replying between 80% and 100% for weeks with the app closed, and the chat passes the window by the app's estimate. The first run with the app open then finds that the summary request itself does not fit, and skips. Occasional at most. Loss: one skipped run with clear words and Run now. The check is right to stay, because a provider that cuts the text silently would return a summary with turns missing. Qualify the sentence and add a line to the known limitations.

**E6. EDITORIAL, fix-in-this-PR. The end table lacks `skipped` / `conversation-full` after the summary.** `conversationBytes` counts the record, so the summary counts. The recheck, or `appendUserTurn`, can then refuse the message. The next run is refused before the claim, so nothing is paid twice. Rare with the 4 MiB default. Add the reason to a row.

**E7. EDITORIAL, fix-in-this-PR. One end check is missing from step 3.** `await refreshLooseTools()` sits between the start of the run and the request. Say that `endReason` is checked after it, so a Stop there sends nothing. Also say that the summary's own signal is aborted at once when `run.signal` already is, and that its listener is removed.

## Maintainer questions

- Q1, as in the plan, with the consequence in E4 added to the "yes" option. The PR waits for the answer.

## Non-blocking improvements

- The gain is measured before the claim and the source is read after it. If the user presses "Compact now" in between, one summary with little gain can be paid. Very rare. `runClaimed` could call `planRunSummary` again, or accept it.

## Simpler path

None found. Storing the message first, as a normal send does, would drop the split of the stretch, but every failed summary would then leave an unanswered message or need a withdrawal. The planned order removes that failure class.

## Evidence (source read)

1. **Order and awaits.** In `runClaimed` the stretch up to the append has no await. The plan keeps that without a summary, and repeats the checks and the append in one step with one. After the answer, the end check, `checkSummary` and the store run without an await. `startMinutes`, the keep-alive and the `finally` cover the new steps.
2. **Attempt numbers.** The state file requires `n === attempts + 1`. K/SchedClaims.kt requires `n == attempt + 1`, and its special case `n == 1` is never reached. `readRunEntry` and Kotlin have no upper limit. `cap-tokens` writes the day and leaves the attempt; `cancelled`, `stale` and `day-unreadable` write nothing. The plan's token rule for each refusal is right.
3. **Counted once.** `settle` adds only the verdict's tokens, and the plan passes 0 after an accepted note or `cap-tokens`. `addUsageTo` runs once per entry. The Android port returns no `tokensLeft`, so null stays null.
4. **Store guard.** `readCompaction` answers undefined when `through` is gone, so "none both times" is well defined. `writeRecordField` changes one member, keeps the turns and asks for a save for `compaction`. The guard compares the whole previous summary, so no clock decides.
5. **Other writers during the run.** A typed send is refused at its start and again after preparing (`utilityRunLive`). "Compact now" fails at `startUtilityRun`. Binding answers `running`. `takeBack` refuses a busy chat. A stopped typed send that is still unwinding in a chat the user left can add its reply; that turn comes after `through`, which the guard accepts.
6. **Another page or sync.** `conversationMerge.ts` waits while the chat is busy, then asks when both sides changed it, or parks when it cannot ask. The wait has no limit, so the plan's rule never to await a save in steps 3 to 7 is needed, and it is stated.
7. **Normal send unchanged.** `runCompaction` keeps its request arguments, its check and `storeCompaction`. The observer adds nothing to the request object. `compactionGolden.test.ts` and `compaction.svelte.test.ts` guard this.
8. **Plugin limits.** The guard goes by signal identity, so a separate signal limits the summary without limiting the reply.
9. **Older versions.** Checked at v0.1.5, v0.1.6 and 5c72b686 (0.1.4): an unknown `failed` reason gets the general headline, `RUN_NOW_SKIP_REASONS` lists only `skipped` reasons, and Kotlin `settle` stores any reason. The "Last: failed" row was not opened at those versions. 0.1.3 was not opened.
10. **R tests.** Each needs a request, or an outcome other than `skipped` `prompt-too-long`. The base skips at 80% before the claim, so each fails there for the stated reason, as long as its fixture reaches 80%. This is reasoning, not execution.
11. **Mutants.** All others are killed by the named tests as described. For "`endReason` not checked between the answer and the store", the summary would not be stored anyway, because the aborted signal already gives `aborted`; T6 kills it through the reason it asserts, so that assertion must stay.

## Artifacts

Only this file.
