[REJECT]
Commit read: 866507d5eb07f0753af184da93f4dacd8e979902, against its second parent e7ae66ded. Gate 2, round 1, #3058 L48, opus-reviewer.

## Summary

One blocker (F1), small to fix: a scheduled summary can cover a last reply that still offers Continue. Continue then removes the turn the summary ends at. The new summary is no longer used, the older one is already overwritten, and a chat longer than the window fails to send. The base does not do this. Everything else in the design holds. F2 and F3 are wording.

7590006e3 (locales, handoff, one word change in `en.ts`) landed on the branch while I read. I did not review it.

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR, plan-level: no. Continue after a scheduled summary loses every summary of the chat

- **Contract.** `continueCapped` (`src/ts/process/utility/conversations/conversationStore.ts`): "`compaction.through` never names a removed turn: a compaction never covers the newest user message, and the pair's user turn is the newest." `summarySourceOf` breaks this on purpose: its virtual user turn makes the last stored turn the end of the summary. `withdrawScheduledTurn` already moves `through` for its own case; `continueCapped` does not.
- **Steps.**
  1. A chat with a schedule has an earlier summary, and its last reply stopped at the tool-round or tool-error limit, so it offers Continue.
  2. A due run finds the chat at 80% or more, summarizes it and stores `through` = that last reply.
  3. The run ends before its message is stored (day's limit, Stop, time limit, chat cap, still too long, paused or edited schedule).
  4. The person presses Continue.
- **Likelihood: occasional.** Step 3 is the normal first result with default limits and a large window: "Tokens per day" starts at 100,000, and a summary request at 80% of a 128k window is already about that size (my arithmetic). Step 1 needs a chat that uses tools.
- **Expected.** Continue sends with a usable summary, as on the base.
- **Observed (executed, `g2.test.ts` E1 and E8, default limits, summary reported at 120,000 tokens).**

| | This commit | Base e7ae66ded |
|---|---|---|
| Ledger | `failed` `cap-tokens`, new summary stored with `through: t4` | `skipped` `prompt-too-long` |
| Continue sends | all old turns, no summary | first summary plus the new turns |
| Usable summary afterwards | none; the record still names the removed `t4` | first summary |
| History longer than the window (10,000) | automatic summary request 12,247, reply request 16,036; both refused by a fake provider that refuses at the window; turn `failed` | reply request 4,069; `done` |

- **Loss.** The paid summary and the older one. No message is lost. A chat whose whole history is longer than the window can't be sent again on that model. By reading, "Compact now" would send the same oversized request, and scheduled runs then skip.
- **Scope.** `summarySourceOf` or `continueCapped`, and the doc comment of `continueCapped`, which is now false.
- **Closure.** A test through the runner: earlier summary, last reply capped, summary stored, run ended before its message, then `continueUtility`. The request holds a usable summary and not the turns it covers, the record's `through` names a stored turn, and the open view equals the store. It must fail on 866507d5e. The comment is true again.
- **Possible fixes (advisory).** End the source before a last pair that `canContinueCapped` accepts, and count that pair in `kept`; or move `through` in `continueCapped` as `withdrawScheduledTurn` does, and keep the open view's `compaction` in step.

### F2. EDITORIAL, fix-in-this-PR. Two comments on `tokensLeft` are false now

`LoopRun.tokensLeft` and `RunContext.tokensLeft` in `scheduledRun.ts` say "The day's tokens left at the claim". The shared `note` now lowers the value by every counted try, so the loop gets what is left after the summary. Correct both.

### F3. EDITORIAL, fix-in-this-PR. The card promises a summary that a model with an unknown window never gets

`cardSummaryNote` shows on every desktop and Android card: "If the conversation gets too long for the model, a run summarizes it first." With an unknown context size `planRunSummary` always answers `send`. The chat screen already says so for such a model (`compactNoAuto`). Show the note only when the window of the run's model is known, or say the exception in the note.

## Answers to the brief

1. **Saved data.** Apart from F1, holds.
   - The step writes only `compaction`, `lastPrompt: null` and `usage`. No await sits between the end check and the store.
   - The store compares the earlier summary and every covered turn. Stopped and failed turns keep their label.
   - A typed send, "Compact now", binding an assistant and the fast-forward all wait or are refused while the run is live.
   - A second summary folds in the first (E7).
   - Duplicate turn ids: the turns after the first copy are sent beside the summary, and the next day pays again (E5). Ids are UUIDs or derived per slot, so I found no way to reach this.
2. **Ends.** Stop, minutes, restore, delete, pause, edit, failure and limits settle once, and the run is ended and released in `finally`.
   - Stop aborts the pending request itself (E3).
   - A throw after the claim has no catch: the run is released, but the slot stays `claimed` until the next start (E2, with a forced throw from the estimate). By reading, no production path throws there: `estimatePrompt` answers 0 on an error, `refreshLooseTools` catches its reads, and the state-file port's updater is documented as never rejecting.
3. **Counting.** Each request counts once in the day and in the chat. Attempt numbers rise by one on the page and match the `attempt + 1` check in `SchedClaims.kt`, which has no upper bound. Limits of 0 work. Lowering `tokensLeft` in the shared function is right; only the comments lag (F2). It has no effect on reply retries, because the loop is built before them.
4. **Repeats.** Not in normal use after a stored summary. A summary that fails the same way each time is paid at every due run. With a preset reply length of 500 and an answer cut at its length, three days gave three paid requests and three `failed` `summary` (E6). The person is told each time and "Compact now" accepts the cut text, so this is a known limitation; the PR body lacks it.
5. **Normal send and Compact now.** Same request arguments, same byte check, same store; `cut` and `transient` are ignored there. The only addition is the observer callback, which changes nothing. A run below 80% makes the same single estimate, and Node keeps its old rule.
6. **Plugins.** The summary's signal is limited in the same cases as a normal send's; the reply's signal is unchanged.
7. **0.1.4, 0.1.5, 0.1.6.** Read at the three commits: `readCompaction` is identical, `attempts` has no bound in the ledger reader, reason `summary` falls back to "Scheduled run failed", and Run now is not offered for it.
8. **Texts.** F3. Also, `capReplyTokensSummary` shows on a Node page, where runs make no summary until PR 2: known limitation. The other new and changed texts are true where they show.
9. **Tests.** On the base all 38 tests of `runSummaryRun` and T19 fail, for the intended reason (no summary request, or `skipped`). Mutants below.

## My mutants (scratch copy)

| Mutant | Result |
|---|---|
| A. Stop does not reach the summary request | **survives**; E3 kills it |
| B. Stop after a counted failed try returns its tokens again | **survives**; E4 kills it |
| C. No end check after a counted failed try | **survives**; E4 kills it |
| G. A failed usage meter does not mark the text as cut | **survives** |
| J. The earlier summary is not folded in | **survives**; E7 kills it |
| L. No end check after the retry wait | survives; the check after the count catches it |
| D. Window not measured again after the summary | killed by T14 |
| E. `lastPrompt` kept | killed by T16, T16b |
| F. Node plans a summary | killed by T20 |
| H. Every failure is tried again | killed by T4 |
| I. A `cap-tokens` refusal returns the tokens | killed by T9 |
| K. The page mirror is never released | killed by T2 |

## Non-blocking improvements

- Add tests for mutants A, B and J with the F1 fix. My runs show the code is right today, so this is no verification gap. J matters most: every later summary of a chat depends on it, and T3 only covers a chat without one.
- PR body, known limitations: a preset with a small reply length can make every run pay for a summary that fails; with a large window the first summary can use the whole day's limit, so that day's message is not sent and other schedules are skipped.
- A catch around `summarizeFirst` that settles `failed` would free the slot after an unexpected throw.

## Maintainer questions

None.

## Evidence

- Snapshot: `git archive` of both commits in scratch, junction to the shared `node_modules`, all runs through `lightrun.mjs`. Synthetic data; no device, no provider.
- This commit: the new and changed test files plus every file matching `compaction`, `scheduledRun`, `runNotes`: 705 passed. Four files failed to load because my copy lacked `src-tauri/tests`. After adding it, `runSummaryPause` and `runNotesPause` passed; I did not rerun two unrelated Undo dialog files.
- Types: `svelte-check` ran out of memory at a 7 GB heap, so it gave **no result**. `tsc` over the changed schedule modules and four new test files gave no error in `schedules/` or `utilityConversation.svelte.ts`; its other errors come from `import.meta.env` types missing in my config. The two changed Svelte files are not type-checked. CI's `pnpm check` has to cover this.
- `localeParity` not run: the locales were outside this commit.
- By reading only: Kotlin, older versions, plugin limits beyond T18, fast-forward behavior.

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedsum-g2`: `tree` and `base` (source copies, junctions removed), `mut.py`, `mut2.py`, `out.log`, `t1.log`, `t2.log`, `check.log`, `tsc.log`. My tests E1 to E8 are `src/ts/process/utility/schedules/tests/g2.test.ts` in both copies. The worktree was not changed.
