[EDITORIAL]
Gate 1, round 1, L48 of #3058 on the Node server. Plan `plan-r1.md`, source 656f9f6cc (clean worktree), opus-reviewer.

## Summary

The approach holds. A run or a page uses a summary only on the turns it was made from, old pages keep the record, and nothing that waits is lost. No finding blocks. Four corrections (E1 to E4) belong in the implementation checklist. **E1 is the one that matters:** the plan breaks the Continue rule in one rare case, and I reproduced that case with the existing functions.

Caveat: no plan code exists yet. Everything except E1 is by reading.

## Findings

### E1. EDITORIAL, fix-in-this-PR. A summary can end at a message that Continue later removes

- **What the plan misses.** The runner cannot see that a page is still answering. A page saves the person's message at once and its reply only at the end. `busyOn` in `scheduledRun.ts` knows only its own page. So the runner can read a chat that ends with an unanswered user turn, and `summarySourceOf` then makes that turn the end of the summary. On the page this can't happen, because the run waits for the reply.
- **Steps.**
  1. A person sends a message in the chat, and the reply uses tools for some minutes.
  2. A due run reads the chat in that time and summarizes it, up to and including the new message.
  3. The person's reply stops at its round or error limit.
  4. A page stores the summary before the scheduled reply arrives, or the run ends without one.
  5. The person presses Continue.
- **Likelihood: rare.** Step 2 also needs a chat that is too long for the schedule's model but was not summarized by the person's own send, for example a schedule with a smaller model. An imported scheduled reply takes Continue away.
- **Loss.** No turn. The new summary becomes unusable and the earlier one is already overwritten, so the whole history is sent again. If that is longer than the window, the chat can't be sent on that model. This is the result of F1 in `g2-summary.md`.
- **Executed.** `g1r1.test.ts` with today's `summarySourceOf`, `storeRunSummary` and `continueCapped`:

| Step | Result |
|---|---|
| `through` of the summary read while `u9` has no reply | `u9` |
| Store after the capped reply `a9` was saved | `true` |
| `readCompaction` after Continue | none; the record still names `u9` |
| Next request | every old turn, no summary |

- **Why it does not block.** Several independent events must meet, all turns stay, and a new summary on a larger model repairs the chat. It should still be fixed: the change is small, and the comment of `continueCapped` ("a scheduled summary ... ends before any pair Continue removes") would become false.
- **Closure.** On the server, a last user turn without a reply stays out of the source, as the Continue pair does, and counts in `kept` of `planRunSummary`. The page keeps today's rule. A check at import alone is not enough: another page can store the summary while the first one still answers. Test: a runner row with a trailing user turn, where `through` is the turn before it and the reply request holds it; then store, capped reply, Continue, and the summary is still usable. Mutant: the trailing turn is covered.

### E2. EDITORIAL, fix-in-this-PR. Say that a failed removal also stops the chat's later summaries

- Section 6 stops the chat "once a record stays", but step 5 does not say what a failed `outboxConsume` counts as.
- **Steps.** Two summaries wait. The page stores the first, its removal fails, and the page goes on and stores the second. At the next pass the first is neither stored nor fitting, so it is refused, removed, and its tokens are added a second time.
- A removal fails easily here: a new pass sets the host's `cache` to null, and `outboxConsume` then answers `unavailable`. `importSummaries` runs outside the core's `running` guard, so a second trigger can start such a pass.
- **Likelihood: rare** (two waiting summaries). **Loss:** tokens counted twice in the chat.
- **Closure.** Any removal answer other than `removed` or `absent` counts as "stays". Add the case to I5.

### E3. EDITORIAL, fix-in-this-PR. The restore argument for the removal is not exact

- The plan says `outboxConsume` sends the listing's `restoreGen`, so a restore in between is refused. It sends the generation of the **cached** listing, which a pass started meanwhile may have replaced with a newer one.
- The result is still right, for another reason: `consume` in `scheduleOutbox.cjs` classifies the record itself and refuses `deliver` for a dropped one.
- **Closure.** Correct the sentence, and do not repeat it in a code comment.

### E4. EDITORIAL, fix-in-this-PR. The delivery window of the reply starts after the summary

- `produce` takes its own `startedAt`, and `deliverNode` uses it for "what is left of the run's minutes". With a summary before it, that window can end after the run's limit, at most 240 seconds after the reply is complete.
- **Loss:** none. The header comment of `deliverNode` would be false.
- **Closure.** Give both records the same run start, or correct the comment.

## Answers to the brief

1. **Wrong chat: no.**
   - The store repeats the full comparison (`storeRunSummary`), and the plan's `withSummaries` applies a summary only while its source still fits. The hash only finds the source.
   - Import between read and claim: the runner's tree then holds the summary, the waiting item no longer fits and counts as stored.
   - Page edits during a run: the runner takes no change to a chat with a live run (`conversationMerge.ts`, `host.busy`). The page then refuses the summary if a covered turn changed.
   - Chained summaries: each needs the exact earlier one. If the server's clock went back between two summaries, the order is wrong: the later one is refused and paid again. Rare, one line.
2. **Order and ends: right.**
   - The post comes before the count, so a limit keeps the paid summary. Stop, time limit and restore after the post each reach one settle with the tokens counted once: `refusedSummaryNote` covers the refused count.
   - A 500 after the rename is retried and answers `exists`, because the bytes are the same.
   - One end is missing in the table: another page's save can park the runner while the summary is being made. `recheck(true)` then ends the run `missed` / `cannot-save` after the summary was paid. Most saves are taken without parking, so this is rare. One line in the PR body.
3. **Removal and double count: right, with E2.**
   - A record is refused only on a proven current tree that does not hold what it read. The runner reads committed turns only, so a proven tree without them can't get them later.
   - Two pages: only one gets `removed`. For a stored summary, text and usage are one step.
   - Taking the items out in `fetchAll` leaves the core's rows, strays and count as they are. When two triggers share one pass, the first caller takes the items and the second gets none.
   - Rare: the page stored a summary, the removal failed, and the person then compacts. The next pass refuses the record and counts it twice. One line.
4. **Length check behind the listing: acceptable.**
   - Without an answer from the server, a too long chat now waits and reads `missed` / `late` after 15 minutes, instead of `skipped` at once. The same holds for `busy`, `restore`, `cannot-save` and a plugin answer of `later`.
   - `stamp-unknown`, `outbox-full` and `key-reference` now win over `prompt-too-long`. No slot waits longer than the grace. The full outbox is seen before anything is paid.
5. **Paused runs, notes, cap, `fitWaiting`: right.**
   - A part that goes on makes no summary but reads the waiting one, because `stepWaiting` calls the same reader.
   - `unsaved()` drops every item without a `pair`, so `withWaiting` and `fitWaiting` must both be changed as the plan says. W1 and R4 catch a miss.
   - The cap counts a waiting summary through the same function in all three places.
   - An import between the listing and the proof can count one summary twice for that one run. Rare, corrects itself.
6. **Tests.**
   - The R rows I traced fail on the base for the stated reason: `staticReason` skips at 80% before any read (R1 to R11, E1), `candidateOf` ignores another `kind` (R12), and the server answers 400 for an unknown token (S1). None was run.
   - N rows rest on their mutants, and the list covers the load-bearing ones. Missing: the cases of E1 and E2.
   - Not blocking: no runner row has a page store or drop the summary **between its post and the reply request**. W1 covers it only as a unit.
7. **Simpler path:** see below.

**Old versions, checked with `git show` at 5c72b686f, v0.1.5 and v0.1.6.** `itemOf` has the same hash in all three and the base. `readBlob` requires `kind: 'sched'`, `ATTEMPT_KEYS` is 8, and a record without an owner counts as a stray and is never consumed. None has `waitingReplies.ts`. `validKind` makes the record `unreadable` there. The dropped drain shows its notice once and removes the record, as the plan lists.

**Limits and text.** `HARD_SUMMARY_BYTES` equals the outbox's body limit. `sha256Hex` works on a plain HTTP page. `push.recordStored` ignores the blob. `cardSummaryNote`, `lastReasonSummary` and `lastReasonTooLong` are true on a server page.

## Simpler path

Advisory. No simpler mechanism removes a failure class. A separate record is needed: inside the reply's record the summary would be lost with a failed reply.

One part could go: summaries made on top of a waiting summary. They arise only when saved turns were added while a summary still waited, mostly through an old cached page. Without them the ordering, W2, I5 and E2 disappear. The cost is that such a chat is skipped as too long until a new page opens. The plan's version is small enough to keep.

## Non-blocking improvements

- Ask `outboxFull` once more after the summary is stored. With 255 records waiting, the run then ends before it pays for a reply the server must refuse. Cost: one request per summary. The plan lists the case as a limitation, which is also acceptable.
- Add the runner row named in answer 6.

## Maintainer questions

None.

## Evidence

- Read in the worktree: `scheduledRun.ts` (due slot, claim, summary, produce, delivery, paused parts), `runSummary.ts`, `waitingReplies.ts`, `scheduleIntake.ts`, `nodeIntakeHost.ts`, `nodeOutboxDrain.ts`, `scheduleOutbox.cjs`, `conversationStore.ts`, `compaction.ts`, `scheduledRunBoot.ts`, the send path of `utilityConversation.svelte.ts`, `saveLoop.ts` and `fastForward` in part, `push.cjs` in part.
- Executed: one scratch test through `lightrun.mjs`, `vitest run src/ts/process/utility/schedules/tests/g1r1.test.ts --maxWorkers=2`, exit 0, 1 passed. Synthetic data, byte store and save loop mocked. It calls the functions in the order of E1; it does not run the runner beside a page. That overlap is by reading.
- Not checked: Android, a real server, a real provider, `pnpm check`.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedsumsrv-g1`: `tree` (source copy, `node_modules` junction removed), `result.txt`, `out.log`. The worktree was not changed.
