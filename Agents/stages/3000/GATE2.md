[EDITORIAL]

# Gate 2, round 1: PR #3036 (#3000 + #3024)

## Summary
- No SUBSTANTIVE finding. The change meets both acceptance lists and MC-16920, MC-16921 and MC-16922.
- Four EDITORIAL items: three wording fixes and one missing line under "Known limits". No code change is needed.
- One recommended test addition: four of my mutants survive the PR's tests, because no test stops a reply in round 2 while that round's tools run. The code is correct there; I ran the missing scenarios.
- No Maintainer question and no new-risk hold.
- **CI is not finished.** On this commit "Check, build and release check", the Node smoke test and both image builds pass. All 6 unit-test shards were still pending at my last look. The merge still needs them green.
- Snapshot: 19eab8022, base eaa17b2c5, worktree clean before and after (HEAD and empty diff unchanged).

## Findings

**E1. EDITORIAL, fix-in-this-PR. PR text, first bullet: "Three help texts say so, in all 8 languages."**
- It follows the sentence about the overload retry, so it reads as if the help texts mention the overload. They only name Anthropic next to OpenAI for streaming.
- Suggested: put it after the first sentence, for example "Three help texts now name Anthropic too, in all 8 languages."

**E2. EDITORIAL, fix-in-this-PR. `request.ts`, comment on `keptText`.**
- "A stopped reply that had written something after a tool round was charged carries it too." The kept text is mostly written before the round is charged: in the first-call case, all of it.
- Suggested: "A reply stopped after a tool round was charged carries what it had written, unless that is blank."

**E3. EDITORIAL, fix-in-this-PR. `hybridToolStream.svelte.test.ts`, test "T4 and A-T11 guard: ...".**
- The file header says a `guard:` test passes with or without the change. This one now fails on the old source, because it expects a Claude model in the list. Drop "guard" from the title, or mark it (RR).

**E4. EDITORIAL, known-limitation (one line in the PR body). An empty message can stay after a Stop with "remove incomplete response" on.**
- Steps: `removeIncompleteResponse` on, Response streaming off, no remembered call, and the text before the tool has no punctuation at all (`Let me look that up`). Then Stop.
- `trimUntilPunctuation` cuts such a text to nothing (executed), and the chat stores the result. Before this PR no message was added.
- Likelihood: rare. Loss: that short text, which was lost before as well. A stopped streamed reply already behaves this way. A text that ends with a call mark is not cut (executed).

## Maintainer questions
None.

## Non-blocking improvements
1. **Add two tests for a Stop inside round 2** (recommended; cheap, existing fixtures). These mutants survive all 106 tests of `requestStopAfterTool`:

   | Mutant | What it breaks | Survives |
   |---|---|---|
   | R2 | unstreamed Claude drops the earlier rounds while round 2's first tool runs | yes |
   | R7, R8, R12 | streamed Responses, OpenAI, Google: the new chunk drops the earlier rounds | yes |

   - Test 1, all providers, streaming off: round 1 `A` with c1, round 2 `B` with c2, Stop during c2. Expect `A`, m1, `B`, with marks on and off.
   - Test 2, streamed rows: round 2 calls c2 and c3, Stop during c3. Expect `A`, m1, `B`, m2.
   - Both pass on this commit as my probes P8 and P6, and each mutant above fails one of them. Paste-ready code is in `g2r1/probes.txt`.
   - Why it is not a `verification-gap`: the source is right and the execution shows it. Only the regression guard is missing.
2. The Stop branch in the `catch` of `requestChatData` cannot return a kept text in practice: `requestChatDataMain` already converts a thrown abort (mutant R11 survives). It is harmless.

## Answers to the nine points

1. **#3000: holds.**
   - Only the main send of a Utility or Hybrid conversation uses `streamsWithTools` and `liveRunStream`. Scheduled runs, sub-tasks and compaction build their own requests and are unchanged.
   - The Custom API, pins, own endpoints, Bedrock and the legacy format stay out: the pair needs provider Anthropic and format Anthropic. The host test covers every listed model.
   - Chunks grow, except after an overload that had shown text. The mark stays through textless reads (mutant R10 is killed).
   - The overload notice stays in the normal chat and is gone with `liveRunStream`, with and without tools.
   - Early speech (by reading): the segmenter gets `A`, `A` plus a blank line, then the next text. A changed heard text ends the reading, as MC-16922 says.
   - Batching goes through the same loop; a marked chunk leaves while the tool runs.
2. **The `keptRounds` note: holds.**
   - `requestChatData` makes one per call, and `requestChatDataMain` empties it per attempt.
   - Probes: two overlapping requests that share one argument object and one tool loop do not mix (P2). One argument used twice keeps nothing of the first use (P3). A finished reply and a refused follow-up are never turned into a Stop (P4).
   - Removing the abort check fails 17 tests (R3).
3. **Streaming off: holds for all four providers.** Covered: first call, second call, follow-up, round 2 (P8), thrown and returned aborts, and an answer that arrives after the Stop (P5). In my probes no call ran twice, and no unfinished call was remembered. An open approval card is covered through the gate's own stopped answer, not through a real card.
4. **Streaming on: holds.**
   - The mark leaves before the next call starts.
   - After a cancel, no unhandled rejection was seen, no follow-up was sent and at most the running call ended (P7: 2 calls and 1 request, against 4 and 2 on the old source).
   - Finished replies match 24 recorded literals, and those tests pass on the old source too.
   - With "Simplified tool usage" on, the current round's text stays until the next round, as planned.
5. **Normal chat: holds.**
   - `stoppedWithText` needs an aborted signal, a failure and a kept text. The reply then takes the path of a stopped stream: stored, no `interrupted`, no alert, output trigger or voice, and Continue keeps the old text.
   - Reroll and group chat use the same `return false` as a stopped stream (by reading). A deleted chat or character ends silently in `endGone`.
   - A Stop without kept text adds no message.
   - The raw write at the deadline happens only when nothing was written before.
6. **`settleTurn`: holds.** The turn is `stopped` with the text. If saving had stopped, the later failure only changes state and error.
7. **Merge with #3005: holds.** Both loops keep the order: server error, calls, retire, run. A mutant that skips the error check when calls exist is killed in each loop (R5, R6). The merged `liveRunStream` comment is true.
8. **Tests: they prove the scenarios**, apart from improvement 1. No assertion was weakened: the changed expectations follow from the new route, and the Google guard replaces the Claude one. `sendChatInlineError` mocks the request and `requestStopAfterTool` drives the real one; together they cover the whole way.
9. **Help texts and PR text: true**, apart from E1 and E4. All 8 languages change the same clause in the same three strings; quoted control names, placeholders and escapes are untouched. "Replies arrive all at once, except with ..." matches the route rule. The Batching exception is in the PR's limits.

**Acceptance #3000**

| Row | Result |
|---|---|
| Claude is on the list | met |
| A stopped call is recorded before the reply is stored | met (A-T3) |
| Text before a call stays | met (A-T2) |
| Help texts in 8 languages | met |
| No tool removed | met |

**Acceptance #3024:** met for the normal chat and Hybrid. Claude, OpenAI chat, Responses and Google are covered in the request code. Hybrid's stopped turn is tested with one provider and does not depend on it.

## Accepted limitations checked
The PR's list matches the plan and the code. The Gate 1 corrections E1 to E5 were carried out, and Gate 1's E6 was fixed instead of listed (mutant E6 in `buildB2`, tests for `off` and `balanced`).

## Evidence
Every run used `lightrun.mjs`, `--maxWorkers=2` and in-memory substitution through my own config. No run ended with exit 75. "Old source" is all ten changed source files taken from origin/main.

| Run | Exit | Result |
|---|---|---|
| This commit, 9 changed test files | 0 | 689 passed |
| Old source, 8 of them (without `openAIToolStream`) | 1 | 87 failed, 551 passed. Failed: the reproducers of A-T1 to A-T10, B-T1 to T3, T6 to T9, T11, T12, T14, S-T1, S-T2, S-T4, the deadline tests, and the test of E3 |
| My probes on this commit | 0 | 30 passed in `requestStopAfterTool`, 4 in `sendChatInlineError` |
| My probes on the old source | 1 | 20 failed |

In the first probe run, P2 failed for Claude. My expectation was wrong: a background caller gets only the final answer (MC-16854). I corrected it and reran.

| Own mutant | Result |
|---|---|
| R1 marked chunk with the blank line | killed (A-T2, A-T3, A-T5) |
| R3 conversion without a Stop | killed (17 tests) |
| R4 Google round text without its thought | killed (S-T3) |
| R5, R6 server error ignored when calls exist | killed (T17; "does not run a pending tool call") |
| R9 kept text not stored on a Stop | killed (B-T12, deadline tests) |
| R10 a textless read clears the mark | killed (A-T4, A-T5) |
| R2, R7, R8, R12 | survive the PR's tests, killed by my probes |
| R11 | survives; no visible effect |

**By reading only:** early speech on Claude with tools, reroll, group chat, the unchanged background callers, and the translations.

**Not checked:** a real provider, a native backend, a device, the full suite (CI).

**Artifacts** in `<scratch>/g2r1/`: `result.md`, `probes.txt`, `chatprobes.txt`, `mutants.mjs`, `run.mjs`, `vt.config.mjs`, `trim.mjs`, `base/`, `cache/`, `run-*.log`.
