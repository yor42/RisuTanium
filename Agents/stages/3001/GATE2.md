[EDITORIAL]
Commit read: 11e38bd6bd6c7953dd6895f394814c676bffe360 (`git diff origin/main...11e38bd6b`, clean worktree, PR 3066 head is the same commit)

# Gate 2, #3001 stage 3

## Summary
- No substantive finding. The behaviour matches the checklist, the plan and MC-16990 to 16992. None of the three core questions is a yes.
- Two editorial findings (one comment, one test title), both one-line edits with no behaviour change. One extra known-limit line is suggested for the PR body.
- Caveat: when this was written, the CI check/build job had passed, but the six unit-test shards and the server smoke test were still pending. This verdict does not replace them.

## Findings

**E1. EDITORIAL, fix-in-this-PR, plan-level: no.** `google.ts`, `wrapToolStream`, above `lastValue = initGeminiStreamState()`:
"A follow-up stream that yields no chunk must end the reply, not replay this round's calls."
- The reason was carried over from the old loop and is no longer true. Calls now come from `received`, so `received = next.received` is what prevents a replay.
- The reset now does something else: it keeps the previous round's text from being taken for the text of a follow-up that emitted nothing. That decides empty reply versus finished, and what the hook gets.
- Evidence (executed): without the reset, a follow-up with no chunk still runs the tool only once. But a live reply then ends as finished instead of `Got empty response: {}`, and in the normal chat the hook gets `A` instead of an empty text. Without `received = next.received`, 27 tests fail.
- Closure: the comment gives the present reason, or each of the two lines has its own.
- Optional: the zero-chunk follow-up has no test in the loop's suites. My probes P1 and P2 pass on the commit and fail without the reset. T28's "a body without any event" sends one empty chunk, which does emit, so it does not cover this.

**E2. EDITORIAL, fix-in-this-PR, plan-level: no.** `nativeReplyProviderStreams.test.ts`: the block title "T17: a server error on an owned OpenAI-format stream waits for the source ..." now also runs a "Gemini" row.
- Closure: the title no longer says OpenAI-format only.

## Known limits
The PR's list is true as far as I could check it. One line is missing:
- With "Anti-Server Overload" on, a Google quota refusal (`RESOURCE_EXHAUSTED`) of a follow-up after a tool was repeated in Hybrid until it succeeded or was stopped (`fallBackGemini` on the whole path, Gemini API only). A streamed reply tries `requestRetrys` + 1 times, then fails with the server's message and keeps its text.
  - Steps: setting on, Hybrid with tools, quota spent between two rounds. Likelihood: occasional, only for people who set it. Loss: the user sends again; text and steps stay.
  - It follows the plan's rule for a refused follow-up, so it does not block.

## What was checked in source
1. **Reader.** The error rule, bare JSON, the tail and the ending match the plan. Parts and ending never enter the emitted chunk. `count` and `tail` move only with an emission, so calls always belong to the last text shown.
2. **Order at the end of a round.** Server error (an owned source is waited for first), then record retirement, the round charge, the mark, tools, follow-up. A round with a server error returns before any call or retirement, so its record stays for the replay.
3. **Endings.**

| Ending | Result |
|---|---|
| Stop or cancel at each await | returns with no later tool or request; an unowned cancel waits for the running tool, and Hybrid waits at most 1 s for it |
| Server error, transport failure, round cap, throwing tool | the queue is taken first, then one failure |
| Refused follow-up | live: failure with the server's text; normal chat: alert and normal end, as before |
| Empty reply | MC-16991 and MC-16992 as ruled; the normal chat is unchanged |
| Normal end | one hook, one close |

   I found no path that hangs, ends twice or loses text. `fail` waits only while a chunk is queued, and both `pull` and `cancel` wake it.
4. **Replay.** `failed` reaches both callers. `reconcile.ts` applies the text as incomplete with the failed note, once. `scheduleIntake.ts` checks it before the text and before the import. Only a top-level `error` with content counts, so a normal reply is not read as an error.
5. **Image and audio models.** `google.ts` switches streaming off for them before the request, so the new routes do not lose inline images.
6. **Scope.** No other provider's code, stored format or hook key changed. `getTranStream` is now used by tests only.
7. **Copy.** The three English texts are true. All 7 locales make the same change and keep the setting names, quotes and other sentences.

## What I ran
All runs went through `lightrun.mjs`, named files, `--maxWorkers=2`, from the worktree. Substitution was in memory; the worktree was not edited.

| Run | Result |
|---|---|
| 9 test files on the commit | 652 passed, exit 0 |
| 6 test files with the four changed source files of origin/main | 73 failed, 272 passed. The sampled assertions show the stated reasons: `failed` is false, no rejection, texts merged, no id, cancel before the step, 4 requests instead of 2 |
| 7 own probes (P1 to P7) on the commit | pass: zero-chunk follow-up, live and normal; follow-up that never connects; throwing tool; Stop while the follow-up hangs; a body cut at every byte with Korean text |
| P7: normal chat, 5 scripts x 8 settings, old against new source | the written chunks, errors and request counts are byte-identical (40 cases, 164 chunks) |

Own mutants, against the four loop and reader test files (295 tests):

| Mutant | Result |
|---|---|
| cancel does not wake a waiting failure | killed |
| the source of a follow-up is not the one cancelled | killed |
| `received` / server error of the old round kept | killed (27 / 2) |
| usage / text not delivered on a server error | killed (1 / 20) |
| `lastValue` not reset | survived the suite; killed by P1 and P2 (see E1) |
| no `cancelled` check after retirement, after `encodeToolCall`, after the hook, or in the refused-body loop | survived; by reading, the next check or the closed stream stops the loop anyway |
| `cancelling.abort()` removed | survived; by reading, it only ends the owned wait (at most 2 s while visible) early |

The first run on the old source was my own harness fault (it also replaced `model/providers/google.ts`). It is not evidence and was repeated.

## Not proven
- No real provider and no device. The plan's release rows stay open: returned thoughts, unsigned empty parts, a list as an answer, ids on Vertex, and the error shapes. The PR says that nothing was sent to a real provider.
- The type check and build were not run here; CI passed them for this commit. Unit shards and server smoke were pending.
- I read the locale texts for meaning; I am not a native speaker of each.

## Maintainer questions
None.

## Artifacts
All in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/hybgoogle/g2/`: `vt.config.mjs`, `run.mjs`, `mutants.mjs`, `probe.txt`, `old/`, `cache/`, `runs.txt`, `runs-firsttry.txt`, `chunks-*.json`, `*.log`.

## Follow-up after Gate 2: the wait of test RB2
- CI was red twice on 2f1a7a71e (run 52052965543, one re-run allowed by the maintainer), only in `nativeImportRoute.svelte.test.ts`: RB2, both GB rows and GB1. This ticket changes no file under `src/ts/drive`.
- The logs show the restore still running after RB2 stopped waiting: late, not stuck. A 1.5 s delay in a scratch copy failed the same four tests with the default 1 s wait; with 15 s all 103 passed. Why the runner was slow both times is not proven.
- The maintainer chose to raise that one wait to 15 s in this PR. No assertion changed. A fresh reviewer read the change: [APPROVE], no findings. Its local type check ran out of memory, so CI is the type check.
- Note, not changed: the GB3 rows also pass when their restore is refused as busy.
