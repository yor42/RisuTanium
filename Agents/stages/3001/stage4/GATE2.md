[APPROVE]
Commit read and tested: ac6c213a3e6e0bd45e2815c4bc88c275a0a53b70 (diff against origin/main 02b3cda2b). Working tree clean before and after.

# Gate 2, round 1: #3001 stage 4 and #3072

## Summary
No finding blocks and no required fix. The change does what the checklist and MC-17150 to MC-17154 ask, and the combination with the newer main works in source and in my own probes.

The three questions: saved data at risk, no. Leaked key or an outsider, no. Stuck app, no.

Caveat: at my last look CI had passed type check, build, release check and server smoke test, but the six unit test shards were still running or queued. The merge still needs them green. No real provider was asked by anyone.

## Findings
None SUBSTANTIVE, none EDITORIAL.

## Answers to the brief

**1. Source against plan and checklist**
- `chatStreamTransform.ts`: emissions are unchanged. `received` sits outside the chunk and is set before anything can throw. A recorded reply is read again without `received`, so that path only sees the old code, with `appendStreamingFragment` moved and its body unchanged. SOURCE, and the equivalence tests pass.
- `requests.ts`: calls and the assistant message come from `received.round`; each follow-up gets a new holder. `getTranStream` collects nothing.
- `toolLoop.ts`, `google.ts`: `joinParts` is the join `keepRound` already had. Only the unstreamed joins changed.
- `turnScope.ts`, `typedThoughts.ts`: routes go by model id. DeepSeek counts only on its own host. All four DeepSeek entries have that endpoint.
- `usageCapture.ts`, `utilityConversation.svelte.ts`: one ledger entry per attempt, reported usage wins, and an estimate never sets `firstRound`.

**2. Endings**

| Ending | Result | Basis |
|---|---|---|
| Normal end, several rounds | one end; each assistant message has its own thoughts and calls | EXECUTED (G2-1, G2-L6) |
| Stop during a tool, the first text or the last text | stopped, text kept, counted once | EXECUTED (existing T8, T9, T16 rows; G2-L2 with remembered marks) |
| Stop while the follow-up is still unanswered | stopped, text kept, no hang, counted once | EXECUTED (G2-2) |
| Stop while a refused body is read | returns after the read is cancelled; code unchanged | SOURCE |
| Server error in the text, refused follow-up, refused first request | fails with the server's message, tool runs once, no alert | EXECUTED (changed tests, G2-3) |
| Connection breaks in the second text | fails once, `A\n\nC` kept, only the finished round is estimated | EXECUTED (G2-L3) |
| Round cap | fails with the cap text, finished rounds recorded once | EXECUTED (G2-L1) |
| Empty follow-up | reply ends, no call is replayed | EXECUTED (G2-L5) |
| Token limit, Continue | asked once, reply goes on | EXECUTED (G2-5) |

**3. Reproducers.** I ran six test files with all 11 changed source files replaced in memory by origin/main's: 54 failed, 279 passed. No test titled `guard:` was among the failures. The messages I read match the stated defects: missing thought and detail members, tool called 0 times, `A\n\n\n\nB` instead of `A\n\nB`, no progress call before the tool.

**4. Texts**
- The comments I checked match the code.
- `builtinToolsHelp` differs from the plan's R8 on purpose: main now offers the built-in tools to the user's own servers, so the plan's sentence "Not used with the Custom API or custom models" would be false. The merged text is right.
- Locales, 3 strings in 7 languages: same routes, same conditions, setting names unchanged. This is my reading, not a native speaker's.
- PR text: true. It names both ways back for a Custom server (checklist 2) and the limits of checklist items 3, 5, 11 and 13.

**5. Nothing else changed.** No other route, stored format, hook name or chunk key. Plugins that read request bodies see the extra members in follow-ups, as they already do unstreamed.

## The merge with main
- `ownServerToolsPref` / `pureToolsGate`: a Custom API chat without a workspace now offers the built-in tools and streams. G2-1: text was on screen while the tool ran, and the estimate was exactly 76 in and 58 out, as calculated by hand.
- `ownServerReasoning`: a ticked effort was sent with the tools, and the server's `reasoning_content` went back in the follow-up (G2-1).
- Simplified tool usage on: the same chat goes out with `stream: false` (G2-4).
- `capError(arg.toolLoop)`: the failure names the loop's own limit (G2-L1).
- `toolCallsAsText`: runs only in `requestChatData`. Utility and Hybrid call `requestChatDataMain`, so it does not meet this change. SOURCE.

## Known limits (one line each, optional for the PR)
- A request that was refused, or stopped before its answer began, is not in the estimate. Steps: Stop right after a tool on a server without usage. Occasional; the token count is one prompt too low.

## Non-blocking improvements
- **Test for calls without `index`.** Weakening the rule "a piece with a new id starts a new call while the arguments are empty" fails no test (mutant N8). The code is right: my probes for two argument-less calls and for interleaved pieces pass. One row in `chatStreamReceived.test.ts` would keep it so.
- **Test for "Simplified tool usage" in a streamed normal chat.** Sending the text back despite the setting fails no test (N7, 8 further files tried). The rule is the same as before the change.
- `openAIToolStream`: `liveRunStream ? 'Done' : 'Done'` can be just `'Done'`.

## What I ran
All through `lightrun.mjs` from the worktree, `NODE_OPTIONS=--no-experimental-webstorage`, 2 workers. Substitutions and probes were in memory only.

| Run | Result |
|---|---|
| 12 changed or related test files at the commit (`head1.log`) | exit 0, 809 passed |
| My probes: 7 loop, 5 Hybrid, 2 reader | all passed |
| Base sources, 6 files (`base.log`) | exit 1, 54 failed, 279 passed |

| Mutant | Outcome |
|---|---|
| N1 open request counted from the start of the reply | killed |
| N2 follow-up keeps the first round's `received` | killed |
| N3 prompt size taken from the sum of all requests | killed |
| N4 tool answers left out of later requests | killed |
| N5 text of every generation collected | survives; several generations with tools are refused before sending |
| N6 old join in Google's success path | killed |
| N7 text sent back despite Simplified tool usage | survives, see above |
| N8 new id with empty arguments joins the last call | survives, see above |

The coders' 27 mutants were read in their reports, not repeated.

## Not proven
- Real replies of DeepSeek, OpenRouter, Google's OpenAI-style API or any Custom server. All fixtures are synthetic. The PR's release check covers this.
- Any device, and a hidden Android page during a tool loop. That the loop does not wait for the tokenizer is covered by a test with a tokenizer that never answers.
- The unit test shards on GitHub, unfinished at my last look.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/hybopen/g2/`: `run.mjs`, `cases.mjs`, `probeLoop.txt`, `probeHybrid.txt`, `probeIds.txt`, `base/` (origin/main's 11 files), and one log per run. No repository file, index or branch was changed.

## Follow-up after the review (orchestrator)
- Added the test row for two calls without `index` and without arguments. Mutant N8 now fails it.
- `'Done' : 'Done'` in `openAIToolStream` is simplified. Application code did not change after the reviewed commit.
- No test was added for N7: the rule is the same as before this change.
