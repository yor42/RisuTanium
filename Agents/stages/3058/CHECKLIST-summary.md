# L48 checklist: wins over PLAN-summary.md

From Gate 1 round 1 (`g1-summary.md`, [EDITORIAL]) and MC-17420. Path keys as in the plan.

1. **Q1 is answered: no (MC-17420).** "Reply length" limits the reply only. The summary asks for `summaryMaxTokens(...)`; the text `capReplyTokensSummary` stays.
2. **`requestSummary` takes `maxTokens`**, passed by both callers (E4).
3. **A refused store still counts (E1).** After `storeRunSummary` answers false the run goes to step 5 (the day's count), then on. Never past it.
4. **One usage list per summary try (E3).** The tokens of a failed try are noted before the next try, and those of the last one reach the day once.
5. **`endReason` is checked after `await refreshLooseTools()` too (E7).** A Stop there sends nothing. The summary's own signal is aborted at once when `run.signal` already is, and its listener is removed when the request ends.
6. **`conversation-full` after the summary (E6)** ends `skipped` like `conversation-cap`: summary kept, tokens counted once, no message.
7. **Android, app closed for long (E5).** If the chat has passed the window by then, the summary request does not fit and the run is skipped. Known limitation.
8. **Tests added to the plan's list:**
   - T16b (E2): chat open, the run ends between the store and the message (day's limit, or Stop during the count): view and store are equal. This kills "reload left out".
   - T16, second half: a refused store, and the day still has the summary's tokens.
   - T25 (R): at 80% to 100%, a summary would free less than 20%: no summary, message, reply, `done`. Base: `skipped`. Kills "`send` at 80% skips" in `staticReason`.
   - T26 (R): the summary's usage reaches the chat's token cap: `skipped` `conversation-cap`, summary kept, tokens once.
   - T4 and T5 also assert the day's tokens where a failed try reported usage.
   - T6 keeps its assertion of the reason: that is what kills the missing `endReason`.

From Gate 2 round 1 (`g2-summary.md`, [REJECT]):

9. **A reply that offers Continue is never covered (F1).** When the last two stored turns are a user turn and an assistant turn that `canContinueCapped` accepts, the summary ends before that pair, and the pair counts in `kept`. So `continueCapped` never removes the turn a summary ends at.
10. `tokensLeft` is what is left of the day after every counted try (F2).
11. `cardSummaryNote` shows only when the context size of the run's model is known (F3); the Android line follows it.
