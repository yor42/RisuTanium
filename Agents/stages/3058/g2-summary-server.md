# Round 1

[REJECT]
Commit read: d8362f95587e7a5baee6aedbd4a0141f5e141ac9 (PR #3124), against 007500a2c. Clean worktree. Gate 2, round 1, opus-reviewer.

## Summary

**The behaviour holds; the PR does not compile.** The only blocking finding is one type error in `summaryRecord.ts`, which fails the type check in CI. The fix is about two lines and changes no behaviour.

- Saved data at risk: no. Key or outsider: no. App stuck: no.
- My own cases found no summary on a wrong chat, no lost, changed or held reply, and no record that got stuck.
- One claim is false in a rare case: a summary's tokens can count twice in the chat (F2, one line).
- CI also shows one failed unit test. It is an existing unstable test, not caused by this PR (see "CI on this commit").

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR, plan-level: no. The type check fails

- **Contract:** a PR merges on green CI, and `pnpm check` is part of it. gates.md: a broken build or CI run keeps its own rule.
- **Place:** `readSummaryItem` in `src/ts/process/utility/schedules/summaryRecord.ts`, line 80, member `usage`.
- **Observed:** CI job 161686203370: `Type '{}' is missing the following properties from type 'TokenUsage': input, output, cacheRead, cacheWrite`, then `svelte-check found 1 error`. It is the only error.
- **Cause:** the repository compiles with `strict: false`. There, `usage !== null && !isUsage(usage)` does not narrow `usage` to `TokenUsage | null`. I reproduced it with `tsc` on a small copy of the function: error without `--strict`, none with it.
- **Affected scope:** every run of the check. The build and release steps come after it in the same job, so CI has not run them for this commit.
- **Runtime:** no effect. The checks themselves are right.
- **Closure:** the CI job "Check, build and release check" passes, and the reader still refuses a `usage` that is neither null nor complete. One form that compiles in my copy: `const usage = isUsage(blob.usage) ? blob.usage : null`, and refuse when `usage === null && blob.usage !== null`.

### F2. EDITORIAL, known-limitation. "Its tokens count once" is not always true

- **Where:** the header of `summaryIntake.ts` ("reach the conversation's usage once") and the PR body ("Its tokens count once").
- **Steps:**
  1. A page stores a waiting summary and adds its tokens.
  2. The removal of the record fails, or the save is not confirmed in time. The record stays.
  3. Before the next import, the person presses "Compact now", or a send summarizes the chat.
  4. The next import finds another summary, drops the record and adds the tokens again.
- **Likelihood:** rare. **Loss:** the chat's token count is too high by one summary, so its cap can be reached earlier. No text is lost.
- **Executed:** `g2import.test.ts`, "stored, removal failed, then the person compacts": two usage entries. The Gate 1 report named this case and asked for one line; the PR body does not have it.
- **Closure:** one line under "Known limitations", and the comment says "once, unless the chat got another summary before the record could be removed". No code change is needed.

## Answers to the brief

1. **Saved data: right.**
   - Runner and page both compare the earlier summary and every covered turn again before they use a summary. The page does so in the same step as the store.
   - A summary ends before a waiting reply, a pair Continue removes and a last message without a reply.
   - Random walk against the real server, conversation store, reader and import: 60 seeds of 45 steps with runs, imports, failed requests, edits, Continue and own summaries. After every step the summary in use said exactly what the covered turns say. Turns never changed through an import. Every record left in the end.
2. **Removal and usage: right, except F2.**
   - 32 cases with a second pass on the same page started at a body read or at a removal (fits, refused, stacked, stacked with an edit): stored once, counted once each, nothing left on the server.
   - A lost answer to the removal, a chat edited between the proof and the store, and an unreadable first summary: all end as planned.
   - A restore: the server refuses to remove a dropped record as deliverable. The drain removes it without a notice.
   - Two pages that store the same summary at the same moment write equal records, which the save loop treats as equal (by reading).
3. **The run: right.**
   - Stop and time limit during the post: the record is kept, no reply is asked for, 300 tokens are counted once. The run after the Stop uses the record.
   - Restore during the post: the tries end, `interrupted`.
   - Lost answer: the same bytes go again, one summary, `done`. If every answer is lost: `failed` `summary`, and the next run uses the stored record unpaid.
   - A reply that fails afterwards leaves the summary for the next run.
4. **Later runs do not pay again:** confirmed with the record still listed, and after the page imported both.
   - A page may import the summary while the runner still writes the reply. The runner's save loop then waits for the run and does not park (`conversationMerge.ts`, `waitBlocked`; by reading).
5. **Desktop and Android: as before.** Compared line by line.
   - Nothing waits there, so `withSummaries` returns the same object, and the window, store, usage and message steps are the old ones.
   - `runStart` reaches only `deliver`, which is null there.
   - A part that goes on after an answer passes no `runStart` and keeps its own start.
   - The moved delivery loop has the same steps, order and answers.
6. **Older versions: right, executed with the released code.**
   - Released pages of 5c72b686f (0.1.4) and v0.1.6 against this server: the reply imports, the summary stays and counts as one unreadable reply. It also stays when chat and schedule are gone. After a restore the old page shows one notice and removes it, as the PR body says.
   - Released outbox modules of both: `unreadable`, never removed (409), append refused with 400, readable again by the new one.
   - v0.1.5 has the same intake, drain and outbox files as 0.1.4 (equal hashes), so it was not run by itself.
7. **Merge with #3121: clean.** `scheduleIntake.ts` holds both sides, and this PR adds only the exported `readBody` with a narrower host type. The new `stopped` state does not concern replies of the Node runner: its read rule never says "unfinished".
8. **Tests:** they prove the planned rows. Gaps from my mutants are under "Non-blocking".
9. **Texts and readme:** true on a server page. `cardSummaryNote`, `lastReasonSummary`, `lastReasonTooLong` and `capReplyTokensSummary` fit, and the readme line matches the server. Apart from F2 I found no false claim in the PR body.

## Checklist

| Item | Result |
|---|---|
| 1 unanswered last message | Done in both functions; tests R13 |
| 2 failed removal counts as "stays" | Done; also seen in my overlapping passes |
| 3 no false restore argument | Done |
| 4 one start for both windows | Done; the test covers only the reply's window |
| 5 R14 | Done, both cases |
| 6 mixed states end quietly | Done |

## CI on this commit

Run 52282502947, attempt 1:

- **Check, build and release check:** fails because of F1.
- **Unit tests, shard 5/6:** one failure, `desktopPauseWatch.test.ts`, "the chat's own Stop reaches it", `expected 1 to be 2`. **This is not from this PR.** The test waits one second for a second request, and it sometimes gets none. Run in turn on both trees it failed 2 of 10 times on 007500a2c and 0 of 10 on this commit. Before that, it failed in 2 of 3 runs on this commit. I did not look for the cause. The push that fixes F1 starts a new run; if the test fails again there, repeat that job.

## Non-blocking improvements

Eight of my 21 mutants survived the PR's tests. The code is right in each case and the loss would be small, so these rows are optional:

- the restore check during the summary's post (my test kills it);
- the summary's own delivery window measured from the run's start;
- the time in the run's own copy of the summary equal to the record's;
- an unreadable summary that holds the later one of its chat (coder deviation 3; my test for it passes on the real code);
- a gone chat during a restore;
- saving that stops after the wait;
- a summary that is not valid UTF-8;
- a failure of the whole summary import that must not reach the caller.

The handoff says "Every reader of a chat on the runner goes through `withWaiting` or `withSummaries`". Two early checks read the saved chat directly (the preview for `${NAME}` keys and the first cap check). That is harmless; "every reader that builds or measures the request" would be exact.

Update "Gate 2: pending" in the PR body.

## Maintainer questions

None.

## Evidence

All tests ran in scratch copies through `lightrun.mjs` with `--maxWorkers=2`. Synthetic data; the page's save loop and tree proof are fakes in these tests.

| What | Result |
|---|---|
| The PR's own new and changed tests, 10 files | 245 passed |
| Summary on the page, intake, search replies, drain, outbox, 10 files | 422 passed |
| `scheduledRun*` and `desktopPause*`, 19 files | 258 passed |
| My import cases, `g2import.test.ts` | 94 passed, then 3 more passed |
| My runner cases, `g2run.test.ts` | 10 passed, after I corrected one wrong expectation of my own |
| Released pages 0.1.4 and 0.1.6 against this server, `g2old.test.ts` | 2 passed each |
| Released outbox modules, `oldserver.cjs` | as in answer 6 |
| My mutants, 21 | 13 killed, 8 survived. One of the 13 needed the page's `runSummary` tests |

Not checked: a real browser runner, a real provider, a device, two real pages with the real save loop, the full suite and a local type check of the whole project (CI's result was used). The base failures of the coders' tests were not run again.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedsumsrv-g2`: `tree` (this commit with my tests), `base` (007500a2c), `old-5c72b686f`, `old-v0.1.6`, `mut.py`, `mut.log`, `oldserver.cjs`, `rep.sh`, `t.ts`, `t2.ts`, CI logs and test logs. The `node_modules` junctions are removed. The worktree was not changed.

# Round 2

[APPROVE]
Commit read: 24c9a3100bf6c3eef9cf3d9994933c104b6212c0 (PR #3124), fix diff against 1fb278e3e, plus the uncommitted diff of `Agents/stages/3058/STAGE_HANDOFF.md` and the draft `pr.md`. Gate 2, round 2, opus-reviewer (fresh).

## Summary

**All fixes do what they say. No findings.** F1 and F2 of round 1 are closed.

- Saved data at risk: no. Key or outsider: no. App stuck: no. The fix changes no behaviour of the app.
- **Still open: the full type check.** It was not run here (it runs out of memory on this PC). The CI job "Check, build and release check" must pass after the push, as for every PR.
- **To do with the commit of the handoff:** it names `g2-summary-server.md`, which is not in `Agents/stages/3058` yet. Add that file in the same commit.

## Findings

None.

## Answers to the brief

1. **F1: fixed.**
   - Under `strict: false` the old reader gives the CI error (TS2739) and the new one compiles without an error.
   - The old and the new reader gave the same answer for 8,096 records, 141 of them accepted. For `usage`, both accept null and a complete usage (extra members allowed) and refuse everything else, a missing or `undefined` one included.
   - The narrow type check of the reader, the import and the pause test names none of the three. Its 6 errors are in `hostBridge.ts` and `filesystemclient.ts`, which this fix does not touch.
   - The new assertion covers the missing `usage`, the gap that the fix report named.
2. **F2: the comment is true.** By reading: a stored summary whose record stays is recognized only while it is still the chat's summary (`summaryStored`). After another summary the source no longer matches, so the record is removed and its tokens are added again. I found no other ordinary way to count twice.
3. **The pause test: right.**
   - **Cause, executed:** without the clean-up, runners of earlier tests were woken 304 times in 6 rounds. Every wake came from the end of another run, with the real year 2026 on the clock.
   - **Effect, executed:** with my own random store delays, 57 of 200 tests failed before the fix and 0 of 200 after it.
   - **No hang:** a stopped runner starts no new pass, so the wait ends with the pass under way. With a model that never answers, the hook fails after 10 seconds with "Hook timed out".
   - **No hidden failure:** the clean-up catches nothing, raises no time limit and repeats no test. After a timed-out hook the next test can fail too, which is loud and only follows a real failure.
   - The two given logs say what the brief says (45 of 360 failed, 360 passed).
4. **The docs: true.**
   - Handoff: the merged main commit, the narrower sentence about readers and the new paragraph about the pause test are right.
   - PR body: the token exception, its line under "Known limitations" and "Unstable test fixed" are right. "45 of 360 runs" means single tests: 8 tests in 45 rounds.
   - Its Gate 2 line still says "pending" and is to be filled in.

## Rebuttals

None were made.

## Maintainer questions

None.

## Evidence

All test runs were in a scratch copy of 24c9a3100 through `lightrun.mjs` with `--maxWorkers=2`, on Windows, with the main checkout's `node_modules`.

| What | Result |
|---|---|
| `summaryRecord`, `nodeSummaryIntake`, `nodeRunSummary` tests | 77 passed |
| `desktopPauseWatch.test.ts` | 8 passed (its first run could not load, because my copy lacked a fixture) |
| Repeated with delays of 0 to 12 ms, test file of 1fb278e3e | 57 failed, 143 passed |
| The same, test file of 24c9a3100 | 200 passed |
| Trace of woken runners, `g2trace.test.ts` | 304 wakes, all by a run that ended |
| A model that never answers, `g2hang.test.ts` | hook timeout after 10 s, reported as a failure |
| Reader alone, `tsc --strict false`, before and after | TS2739, then no error |
| Reader before and after, `eq.mjs` | 8,096 records, 0 differences |

Not checked: the full `svelte-check`, the full test suite, and anything of the change that round 1 accepted and this fix does not touch.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedsumsrv-g2r2`: `tree` (scratch copy with `g2fix`, `g2nofix`, `g2trace` and `g2hang` tests), `r`, `eq.mjs`, `gen.py`, `gen2.py` and logs. Its `node_modules` junction is removed. The worktree was not changed.
