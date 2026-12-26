[EDITORIAL]

# Gate 1, round 1: #3000 + #3024

## Summary
- The mechanism is correct and matches MC-16920, MC-16921 and MC-16922. I found no SUBSTANTIVE defect.
- Five wording or test-plan corrections (E1 to E5) and one limitation missing from the list (E6). None needs another round: fold them into the plan or the coder's brief.
- No new-risk hold. No Maintainer question.
- Plan checked: `plan2/result.md`, sha256 8c0191f8...391b (matches). Source: worktree `hybclaude` at bb13deed0; the only untracked file is `Agents/mc/hybclaude.md`.
- This is source reading plus one inline Node probe. No test suite was run, and every reproducer in the plan is still undemonstrated.

## Findings

**E1. EDITORIAL, fix-in-this-PR. The Claude literal for a Stop during the first call contradicts itself.**
- The plan says "Claude's own join stays" and "write the note wherever `kept` changes". `requestClaudeUnstreamed` adds the blank line to `kept` right after the round's text, before any tool, so the note holds `A\n\n`.
- B-T6 and the Stop table expect exactly `A` for all providers. A correct implementation fails the Claude row of B-T6.
- The chat trims (`reformatContent`), Hybrid does not: `settleTurn` stores `keptText` as it is.
- Existing tests already pin `A\n\n` for a refused follow-up (T17 in `requestAfterTool`).
- To do: choose one. Either expect `A\n\n` for Claude in B-T6, or write the note with the bare round text before the join.

**E2. EDITORIAL, fix-in-this-PR. "`keepRound` at the start" needs two exact conditions in `requestHTTPOpenAI`.**
- With "Simplified tool usage" on, the loop sets `messages[last].content = ''`. That object is `dat.choices[0].message` itself. The text must be read before that line, or `keptText` is blank. The B-T6 row with the setting on would catch this.
- `processOpenAIChatText` returns `null` when a JSON extraction is on and the tool round has `content: null`, which is usual for OpenAI. Its declared type is `string`, so `pnpm check` stays silent.
- Today's line guards this with `?? ''`. Without the same guard, a `.trim()` or `.endsWith()` in `keepRound` throws inside the loop's `try` and turns a working reply into a failure before its tool runs.
- To do: name both conditions, and add an OpenAI row to B-T10 (extraction on, `content: null`, the reply finishes as today).

**E3. EDITORIAL, fix-in-this-PR. A-T2, A-T3 and A-T4 would fail on the base for another reason than the one stated.**
- On the base, a Claude Hybrid reply with tools goes through `globalFetch`. In `hybridToolStream` that mock always answers in OpenAI's shape (`data.choices`).
- `requestClaudeUnstreamed` finds no `content`, returns a failure, and the tool never runs. The tests then fail at "the tool was called", not at "content is empty while the tool runs".
- To do: the mock must answer a Claude request with a whole Claude message (`content`, `stop_reason`, `usage`). Then show the stated failure on the base. The plan's Fixtures section does not mention this mock.

**E4. EDITORIAL, fix-in-this-PR. Acceptance B6 (finished texts unchanged, streaming off) has almost no guard for the two loops being edited.**
- S-T3 covers streamed replies only. B-T10 covers one Google extraction case.
- I found no existing test that pins the exact unstreamed success text of OpenAI chat or Google after a tool with text. `requestAfterTool` T25 pins Responses, `claudeToolStream` T26 pins Claude, and `usageNonStream` only uses `toContain('done')`.
- The Google result line is rewritten to reuse the early text. A slip there (for example keeping the text with "Simplified tool usage" on) would pass every listed test. M30 covers the streamed loops only.
- To do: run S-T3 with streaming off too (marks on and off, "Simplified tool usage" on and off) for OpenAI and Google, with literals recorded on the base. Extend M30 to the unstreamed Google line.
- Not SUBSTANTIVE: the edit is one line that Gate 2 sees directly, and the guard is cheap.

**E5. EDITORIAL, fix-in-this-PR. Stage A changes Utility replies too, not only Hybrid.**
- `runSend` sets `liveRunStream: true` and uses `streamsWithTools` for both modes. Streaming with tools, the "Using tools" line and the missing overload notice therefore also reach Utility conversations on Claude.
- This follows #2999 and leaves the normal chat alone, so it is no breach of MC-16922. The comments, PR title and body should say "Utility and Hybrid".

**E6. EDITORIAL, known-limitation (one line in the PR body). A kept reply can be stored as an empty message once the 10 s stop deadline has passed.**
- Steps: display mode `off` or `balanced`, streaming off. After the Stop, either the request returns more than 10 s later, or the output scripts run longer than that.
- `raceUntil` then gives "abandoned" and nothing is written. The message pushed with empty text stays and its `interrupted` mark is removed. `strong` writes the raw text first and is safe.
- The late return is possible because `dispatchToClient` awaits `beginMCPActivity` (reconnecting a swept MCP client) without racing the Stop.
- Likelihood: rare. The tool list was read from a live client at the start of the send, and the other waits I traced (the approval prompt and the client call) end at the Stop.
- Loss: the text of that unfinished reply, which is lost today as well, plus an empty message.
- The plan's limitation about output scripts covers only streaming on.

## Answers to the eight points

1. **Stage A: holds.**
   - Only `utilityConversation.svelte.ts` sets `liveRunStream`. The marked chunk, the textless reads and the early `emit(prefix)` on overload fit `claudeRoundStream`, batched too: a batch reports its text once per round.
   - After an overload, `fail` still re-sends the kept text, because `lastSent` is then the prefix.
   - The segmenter returns nothing for a snapshot that is a prefix of the last one, so early speech survives the shortened text.
   - The new row admits the built-in and the listed (dynamic) Anthropic models. Without a pin or endpoint `customURL` is unset, so they go to `api.anthropic.com`. Bedrock, legacy, NanoGPT and Ollama Cloud differ in provider or format.
   - Stage A needs nothing from B and touches no file on the #3005 list.

2. **The `keptRounds` note: holds.**
   - `requestChatData` spreads its argument per attempt, and `requestChatDataMain` empties the note. After a tool ran there is no retry and no fallback. `runLLM` and `runSubTask` build new argument objects, so their rounds cannot reach the outer note.
   - Converting the thrown abort after `settleUsageFailure`, and the returned one after `settleUsage`, leaves the ledger as today.
   - Direct callers checked: the scheduled run, the sub-task, the compaction and the emotion pick each test their signal before they use the result. The plugin API's `runLLMModel` passes no tools, so it never has a note. Only the chat, `settleTurn` and the Responses recursion read `keptText`; the recursion never sees a stopped result.

3. **Unstreamed loops: hold, with E1 and E2.** One charge gives one `keepRound` call. The Google and OpenAI follow-up retries repeat only a level that ran no tool. The parts joined with one blank line equal each provider's own success join when a round has text and marks.

4. **Streamed loops: hold.**
   - A chunk enqueued inside `start()` reaches the reader while the next tool is held (probe below).
   - Google and Responses have no `cancel()`. Enqueuing or closing after a cancel throws, and the stream swallows the rejected `start`; no unhandled rejection was seen.
   - The later prefix chunk is unchanged, so finished texts stay the same. In a live OpenAI run the new chunk is a prefix of it.
   - In the Responses loop the callback must stay outside the `try`, as the plan says.

5. **`index.svelte.ts`: holds, with E6.**
   - The claim about the next read is right: `readLatest` hands out the pending value before a stored failure, also when the consumer is slow (probe below). The catch then sees the aborted signal and treats it as a Stop.
   - `interrupted` is deleted in the `finally`. `return false` comes before the error, rerolls, output trigger, voice and alert. Continue keeps its prefix, and a group member follows the same branch.
   - The reply grant is offered only without tools, so a kept reply never owns a record.

6. **`settleTurn`: holds.** Moving the copy above the aborted check gives `stopped` with text. In the `stoppedForSave` case the later `failedTurn` overwrites state and error only, so the text stays, as its comment promises.

7. **Tests and mutants: E1 to E4.**
   - The other reproducers fail on the base for the stated reason, by reading, and each mutant has a test that would fail.
   - The list of existing tests to change is complete as far as I could trace. I checked the suites that send through Claude: `pureToolsRun`, `subRun` and `toolDispatchRefusal` leave Response streaming off, and their Stop rows use `toMatchObject`. `claudeToolUnstreamed` T10 calls `requestClaude` directly and has no note.

8. **Stage order: sound.** A and B1 touch none of the #3005 files. With B1 alone the unstreamed normal chat discards a stopped reply as today, because its early `return false` is still there. The plan rightly sends a split into two PRs to the maintainer.

## Known limitations I agree with
The plan's own list stands. Add E6.

## Maintainer questions
None.

## Non-blocking improvements
- For E6: when the first pass of a kept reply is abandoned, write the raw text once with `writeReplyData`, as the unstreamed success branch already does. Benefit: no empty message. Cost: about two more lines in a file #3005 also changes.

## Simpler path
None found that removes the failure class. The complexity comes from four separate tool loops, three of them recursive, that each drop their rounds on an early return. One shared round loop would remove it, but that is a larger rewrite across the files #3005 is changing. The note object is the smallest coherent mechanism.

I looked at reusing the unstreamed success branch for a stopped reply. It stores raw text at the deadline, but it also calls `runInlayScreen`, which can start an image generation after a Stop. The plan's stream branch is the safer choice.

## Evidence
**Read at bb13deed0**
- Request code: `claudeRounds.ts`, `toolLoop.ts` (gates), `request.ts` (`requestChatData`, `requestChatDataMain`, `requestChatDataByFormat`), `anthropic.ts` (HTTP, batch and unstreamed paths), `google.ts` and `openAI/requests.ts` (both loops), `openAI/responses.ts` (both loops), `chatBodyParse.ts`, `geminiStreamTransform.ts`, `streamText.ts`, `finishReason.ts`.
- Chat and Hybrid: `index.svelte.ts` (request to the end of the reply branches), `latestSnapshot.ts`, `abortRace.ts`, `usageCapture.ts`, `turnScope.ts`, `runActivity.ts`, `earlyRead.ts`, and the relevant parts of `segmenter.ts`, `utilityConversation.svelte.ts`, `subRun.ts`, `scheduledRun.ts`, `mcp.ts` and `aiaccess.ts`.
- Tests: the relevant parts of the suites named above.
- Issues #3000 (with comments), #3024, #3005, and the four MC files.

**Executed: one inline `node` probe (v26.13.0), nothing written.** It used the real `latestSnapshot.ts` and `streamText.ts`, with a small copy of the usage pass-through.
- `failedReplyStream('A', ...)` through `readLatest`: first `next()` gives `A`, the second throws. The same when the consumer waits 20 ms first.
- A loop inside `start()` that sends `A`, then `A` plus m1, then holds a second tool: the reader had both texts while the tool was held. After the cancel, a late enqueue reached nobody and there was no unhandled rejection.

**Not checked:** a real provider, a native backend, a device, the #3005 branch (no open PR for it), and the 7 translations.

**Artifacts:** this file only.
