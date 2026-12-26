# #2992 sizing: Hybrid replies that stream while tools are offered

Date: 2026-12-26. Base: origin/main 02856529b. Documents only, no application code. MC block 16720 to 16729.

Evidence labels: **SOURCE** read in the code at the base; **PROBE** run against the real request code with a fake network (section 9); **DOCS** public provider documentation as returned by web search, not read page by page; **ESTIMATE** a judgement.

## 1. Answer

It can be built, in four stages, and most of the machinery exists. The normal chat already has streaming tool loops for OpenAI-style services and for Google. Claude has none.

- **What a converted route gains:** with Response streaming on, the text appears while it is written in chats that offer tools. Today those chats show "waiting" until the last tool has finished.
- **What the voice gains is narrower than the issue suggests.** Early speech stops at the first thought in a reply (MC-16460) and works only on the routes in `typedThoughts.ts`. It would gain OpenAI models and Claude with thinking off. Google models normally begin with a thought summary, so they would still be read at the end. DeepSeek, OpenRouter and Custom are not on the early-speech list.
- **Response streaming is a user setting.** `requestChatDataByFormat` requires it (`request.ts:822`), and `database.svelte.ts` gives it no default, so it stays off until someone turns it on.
- **No tool is removed** in any stage.

**Decision (maintainer, 2026-12-26, MC-16720 and MC-16721):** build S1 and S2; S3 and S4 wait in one issue; the Claude defect below gets its own ticket and comes first.

| Issue | Content |
|---|---|
| #2998 | the streamed Claude tool loop for the normal chat (most of S2's code) |
| #2999 | S1 |
| #3000 | S2: switch Claude on in Hybrid, after #2998 and #2999 |
| #3001 | later: S3 and S4 |

A defect in the normal chat was found on the way: **with Response streaming on, a Claude reply that calls a tool simply ends, and the tool never runs** (PROBE 1). Ticket #2998 fixes it.

## 2. What decides streaming today

| Place | Rule |
|---|---|
| `utility/turnScope.ts:24` | streams only when no tool is offered. `buildTurnScope` already accepts a replacement rule (`streamingPolicy`), which no caller uses |
| `utilityConversation.svelte.ts:2250` | the one call for Hybrid. The Utility screen, Quick Chat, the side chat and a schedule's "Run now" send through the same code, so they change too |
| `utility/subRun.ts:71` | a sub-task never streams, set by itself |
| `schedules/scheduledRequestRest.ts:53` | a scheduled run with tools never streams, set by itself; it does not read the rule in `turnScope.ts` |
| `utility/pureToolsGate.ts:20` | the Custom endpoint and typed custom models are not offered the built-in tools. They stream today unless a workspace, folder or other tool source is in use |

So the Hybrid rule can become "stream when no tool is offered, or when this route's streaming tool loop is proven", without touching sub-tasks or scheduled runs.

`UTILITY_FORMATS` (`utilityConversation.svelte.ts:610`) admits four formats: OpenAI-compatible chat, Anthropic, Google and Vertex Gemini. The OpenAI Responses API and Claude on Bedrock cannot be used in Hybrid and are out of scope.

## 3. The tool loop, route by route

"Whole" is today's Hybrid path; "stream" is the loop the normal chat uses.

| Route | How calls arrive in a stream | Text before a call; several calls | Thoughts and signatures sent back | State |
|---|---|---|---|---|
| **OpenAI** | argument pieces per call index, joined in `chatStreamTransform.ts` | kept; run in order | none reach the app on this API | loop exists (`requests.ts:1054`). Gap: a call with empty arguments is skipped and left unanswered; the whole path runs it (PROBE 3) |
| **DeepSeek** | same | same | `reasoning_content` is split out of the text and sent back for models with the `deepSeekThinkingInput` flag (`requests.ts:1104`). DOCS: leaving it out gives a 400 | loop exists, same gap. The flag covers the V4 entries; the plain chat entry has no thinking to return |
| **OpenRouter** | same | same | **lost.** The stream drops `reasoning_details` and sends the thought back as answer text; the whole path returns the message unchanged (PROBE 2). DOCS: reasoning blocks must match what the model produced | loop exists, needs work |
| **Custom** | depends on its chosen format | same | as OpenRouter for OpenAI-style servers. Per-call extras such as `extra_content` (Google's signature in its OpenAI-style API) are lost too (PROBE 2) | loop exists for OpenAI and Google style, none for Claude style |
| **Anthropic** | DOCS: `tool_use` block, then `input_json_delta` pieces, then block stop | the reader keeps text only | DOCS: thinking blocks go back with their signature during a tool loop. The reader ignores `signature_delta` | **no loop.** `anthropicStreamRead.ts` ignores tool blocks (PROBE 1) |
| **Google** | complete calls, one part each | kept; run in order | **altered.** Text parts are merged, the last call's signature is put on the first call, and call ids are dropped; the whole path returns the parts as they came, except thoughts (PROBE 5). DOCS: do not merge signed and unsigned parts; a signature can arrive on an empty text part, which the reader skips; echo the call id | loop exists (`google.ts:1029`), needs work. When only the first call is signed, the documented normal case, that signature lands correctly |
| **Vertex** | same code as Google | same | same | as Google |

Today's whole path for Claude drops text written before a tool call: the user sees only the last part (PROBE 1b). A stream shows that text as it arrives, so it has to stay. The other routes already keep it.

## 4. Saving, Stop, retry, approvals and scheduled runs

- **Saving.** No format change. The reply is stored once, when the run ends (`persistSettled`, `utilityConversation.svelte.ts:2039`).
- **Stop needs a small change.** On both paths Stop abandons a running tool at once (`raceAbort` in `mcp/mcp.ts:406`). The tool may still finish afterwards, and its step is recorded as stopped, without Undo. That is today's behaviour and streaming does not change it. The difference is the order: the whole path records the stopped step before the reply ends, while with a stream the reader ends first (PROBE 6). The reply could then be stored without that step; whether this happens in the real engine was not run. S1 must let the tool loop record the stopped call before the reply is stored, without waiting for the tool itself. Cancelling the reader gives nothing to wait for, so S1's plan must name that signal.
- **Retry.** A request that fails before the first byte is still retried and can move to a fallback model. After that, a broken stream ends the reply as failed and keeps its text. A follow-up request that is refused after a tool ran closes the reply as finished, with an alert, as OpenAI-style and Google replies do today. Claude today fails the request instead; S2 has to keep that or change it. A server error sent inside an OpenAI-style stream is ignored: the half reply looks finished (PROBE 4). The Claude reader writes such an error into the reply text and ends normally; the Google reader has no case for it. Tool-free streams have this today; it matters more with tools.
- **Skipped steps.** Streamed replies skip the plugin after-request hooks, the banned-script retry and the blank-reply fallback (`request.ts`, all three test for `success`). Tool-free Hybrid replies already skip them.
- **Approvals and limits.** Both loops use the same `callTool`, round limit, token budget and save gates, so cards, the cap question and the unsaved-page stop behave the same. The card would open below text already on screen.
- **Android in the background: not proven.** The whole path marks its requests so that a reply arrives while a hidden page is frozen (`deliverWhileFrozen`). A streamed loop needs the page to read each round and start the next. Needs a Note 9 row.
- **Scheduled runs and #2600.** Runs that start on their schedule are unchanged (section 2). The #2600 worktree, read on 2026-12-26 with its uncommitted changes, lets an unattended run pause a folder write for approval: the tool gate, the runners, their stores and the Node server. In `toolLoop.ts` it adds only an optional `pre` field and comments. It touches none of the provider files, `turnScope.ts` or `utilityConversation.svelte.ts`. The stages here need no edit to its files.

## 5. Usage and cost

- The number of requests and tokens does not change: one request per tool round either way.
- Each round's usage is added up in both paths. In a stream it arrives at the end of the round, before the tools run, so the token cap still sees it.
- OpenAI is asked for usage in streams (`streamUsageHosts.ts:6`). DOCS: DeepSeek and OpenRouter send it without being asked. Claude and Google send it in the stream.
- **A Custom server that sends no usage in streams would fall back to an estimate.** The estimate covers the first prompt and the visible text only, not the tool rounds, so the shown figure and the token cap would read too low.

## 6. What the user would notice without the voice

- Text appears as it is written, including a sentence such as "Let me look that up" before a tool runs. With Claude, that sentence would now also stay in the finished reply.
- Thoughts appear while they are written on routes that send them.
- Once text is on screen, the "waiting" line is gone, so nothing in the reply itself says that a tool is running.
- With "Simplified tool usage" on (off by default), OpenAI and Google streams show the text before a tool call and then remove it. If early speech had read it, the changed-reply notice would appear (MC-16464). S1 has to settle this.
- A connection that breaks midway leaves a partial reply marked failed, where today there would be only an error.

## 7. Stages

All stages are Tier 2: they change how a run with tools ends, or what is sent back to a provider in the middle of a tool loop. Line counts are ESTIMATE, code without tests.

| Stage | Content | Files | Size |
|---|---|---|---|
| **S1: shared part and OpenAI** (smallest useful) | a list of routes proven to stream with tools, holding only OpenAI's own service; a stopped call is recorded before the reply is stored; empty-argument calls are answered; an error inside the stream fails the reply; the "Simplified tool usage" case of section 6; help text for early speech (`levelStreamingHelp`, 8 locales) | `turnScope.ts`, `utilityConversation.svelte.ts`, `openAI/requests.ts`, `openAI/chatStreamTransform.ts`, `src/lang/*` | about 150 lines |
| **S2: Claude** | read tool, thinking and signature blocks; a streaming loop with follow-up rounds, overload retry and round limit; an error inside the stream fails the reply; add Claude to the list. Also fixes the normal chat | `anthropicStreamRead.ts`, `anthropic.ts`, `turnScope.ts`, `src/lang/*` | about 250 lines |
| **S3: Google and Vertex** | keep the reply's parts exactly as received and send them back; echo call ids; handle an error inside the stream; add both to the list | `geminiStreamTransform.ts`, `google.ts`, `turnScope.ts`, `src/lang/*` | about 120 lines |
| **S4: DeepSeek, OpenRouter, Custom** | return reasoning and per-call extras unchanged; decide what to do for servers without usage; add the routes that pass | `chatStreamTransform.ts`, `requests.ts`, `streamUsageHosts.ts`, `turnScope.ts` | about 120 lines |

**Order.** S1 first. S2 to S4 each need S1 to switch their route on in Hybrid, and do not need each other. All four edit the route list (one line each, assumed to sit in `turnScope.ts`), and S1 and S4 also share the OpenAI files. The early-speech help text names the routes, so S2 and S3 change it again. Every stage's loop must meet the Stop rule of section 4. The normal-chat fix in S2 does not depend on S1.

**Tests that change.** `utility/tests/requestScopeCheck.ts` asserts "streams only without tools" for every captured request, so S1 changes it. The `hybridSend`, `utilityWorkspaceRun`, `utilityRunKeepAlive` and `utilityConversation` tests assert an unstreamed OpenAI tool run (S1). `toolLoopBound.svelte.test.ts` drives every loop except a streamed Claude one; S2 adds it. The recorded-stream replay tests guard S1 to S4, because the normal chat and its recovery use the same readers.

**Shared risk.** S1 to S4 edit readers that the normal chat uses today.

## 8. Not covered

- Early speech for replies that begin with thoughts (MC-16460) and for DeepSeek (#2936).
- Claude batching (`anthropic.ts:673`) returns only text and thinking, so a tool call is lost there as well, in Hybrid too. Found by reading, not probed.
- Real provider replies. No outside request was made, so each stage's plan should say whether it needs one, with the maintainer's consent.

## Independent check

A fresh reviewer returned [REJECT] on the first version (the Stop claim was wrong) with five editorial findings; all were corrected. A second fresh reviewer returned [EDITORIAL] with five wording findings and no substantive one; those are applied here. The decision and issue list were added afterwards.

## 9. Probes

Twelve tests (probe 6 corrected by the independent check) on a copy of the `toolLoopBound.svelte.test.ts` rig: the real `requestChatData` and provider code, with a fake network and a spy in place of the tools. All ran on 2026-12-26 at the base commit. The copy is not committed; it is at `%TEMP%\risu-b715\toolstream\probe2992.svelte.test.ts.txt`, its output beside it in `scratch.log`, and the corrected Stop run in `check1-stop.txt`.

| Probe | Result |
|---|---|
| 1 Claude, streamed text plus `tool_use` | reply "Let me look.", tools run 0, requests 1 |
| 1b Claude, whole, text plus `tool_use` | reply "done"; the first text is gone |
| 2 OpenRouter with reasoning details and a per-call extra | stream: both missing from the follow-up, the thought sent as content; whole: message returned unchanged |
| 3 call with empty arguments | stream: tool not run, no answer in the follow-up; whole: run and answered |
| 4 error inside an OpenAI-style stream | reply "Half", no error. The comparison case, an HTTP 500 on the whole path, fails with the server's message |
| 5 Google, two text parts and two signed calls | stream: texts merged, second signature on the first call, ids gone; whole: parts unchanged except the thought |
| 6 Stop while a tool runs | the first run used a stand-in tool without the app's Stop handling and wrongly showed the whole path waiting. The independent check repeated it with that handling: on both paths the reply ends before the tool; whole records the stopped step first, stream ends first |

Documentation: [Claude streaming](https://platform.claude.com/docs/en/build-with-claude/streaming), [Claude extended thinking](https://docs.claude.com/en/docs/build-with-claude/extended-thinking), [Gemini thought signatures](https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures), [Vertex thought signatures](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking/thought-signatures), [Gemini function calling](https://ai.google.dev/gemini-api/docs/generate-content/function-calling), [OpenRouter reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens), [OpenRouter streaming](https://openrouter.ai/docs/api_reference/streaming), [DeepSeek thinking mode](https://api-docs.deepseek.com/guides/thinking_mode/), [DeepSeek chat completions](https://api-docs.deepseek.com/api/create-chat-completion/).
