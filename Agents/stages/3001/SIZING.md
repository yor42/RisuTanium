# #3001 stage 3 sizing: Google and Vertex

Date: 2026-12-27. Base: origin/main 160e51bcb. It checks the Google rows of `Agents/stages/2992/SIZING.md` against the code after #2999, #3000 and #3005. Labels: **SOURCE** read at the base; **DOCS** Google documentation as returned by a web search; **REPORTS** public issues of client libraries, as returned by a web search. Nothing was run and no provider was asked.

**Tier 2.** The change decides what goes back to a provider in the middle of a tool loop, how a run with tools ends, and how a recorded reply is read after a restart. Estimate: about 250 lines of code without tests, twice the old figure, because Stop, the error ending and recovery were not counted.

## What the old sizing still gets right (SOURCE)
`google.ts`, `wrapToolStream`: the text parts are merged into one part, the last text signature goes on it, the last call signature goes on the first call, and call ids are dropped. `applyGeminiData` skips a signature on a part with empty text.

## What is new or different
1. **Stop.** `wrapToolStream` in `google.ts` has no `cancel()`. The Hybrid contract of #2999 needs one that settles when the running call has recorded its step.
2. **Live run contract.** `liveRunStream` is not read: no `TOOL_ROUND_KEY`, and from the second round on the chunk after a remembered call lacks the blank line that `composeGeminiDisplay` puts after the prefix, so text on screen changes.
3. **Error.** No reader of the Gemini stream looks at `error`: the live transform, the replay after a restart and the Android intake of a scheduled reply (`replayStreamRecord` answers `failed: false`). A stream that carries an error counts as a finished half reply.
4. **Two shapes of the error (REPORTS).** As a `data: {"error": {code, message, status}}` line after HTTP 200, and as a bare JSON object without `data:`, possibly over several lines. Sources: [js-genai #2087](https://github.com/googleapis/js-genai/issues/2087), [vercel/ai #24318](https://github.com/vercel/ai/issues/24318). Google's own documentation of the shape was not found.
5. **Answers.** A tool with several text results gets several `functionResponse` parts, and one without a result gets a plain string where the app otherwise sends an object. DOCS: exactly one response for each call, with matching id and name ([Gemini 3.5 Flash guide](https://docs.cloud.google.com/gemini/platform/models/guides/gemini-3-5-flash)).
6. **Ids.** DOCS: Gemini 3 always sends an id and it goes back in the answer ([function calling](https://ai.google.dev/gemini-api/docs/generate-content/function-calling)). On Vertex the field is documented for v1beta1 ([reference](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/models/function-calling)); the app calls v1. So an id is sent only when one was received.
7. **Response streaming off.** The whole path returns the parts as received except thoughts, and it drops the id in the answer. With "Simplified tool usage" both paths send calls without their signature. DOCS: a missing signature on the first call of a step gives a 400 ([thought signatures](https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures)).
8. **Early speech follows by itself.** `typedThoughts.ts` lists Google and Vertex already. Once their replies stream with tools, early speech also starts there when a reply has no thoughts. This is a maintainer question.
9. `arg.saveSignatures` is set by no caller, so signature tokens in the text do not occur today.

## Out of scope
DeepSeek, OpenRouter, Custom and the DeepSeek check (stage 4); remembered calls of earlier turns, which are stored without a signature; retrying after an error in the stream.
