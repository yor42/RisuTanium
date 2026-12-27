# Stage handoff: #3056 part 4, row L2, all three groups

## Group 1: NanoGPT, Ollama, Mistral (merged, PR #3089)

- Deliverable: PR from `claude/limits6`, base c13c1c53d, "Refs #3056". Sizing of every refused type: `SIZING-L2.md`. Decisions: `Agents/mc/limits6.md` (MC-17260, MC-17261).
- NanoGPT runs like OpenAI models, tools included, and streams with tools. Ollama (local, and cloud in its four request formats) and Mistral are text only.
- Where things live:
  - `pureToolsGate.ts`: `PURE_TOOL_FORMATS` (tools), `TEXT_ONLY_FORMATS` (none) and `runsWithoutTools`, which the send and the Utility screen both ask. `UTILITY_FORMATS` in `utilityConversation.svelte.ts` is what Utility accepts.
  - A text-only run takes the path of a plugin model: nothing is listed, resolved or registered, and one notice says so. `requestChatDataByFormat` also drops tools a caller passes, because a scheduled run builds its own tool loop.
  - `plainReply`, set in `requestWithPreset` for every Utility, Hybrid and scheduled request: the reply is not cut at "system:" or the user's name, and the main chat's web search switch does not apply.
- Changes that Roleplay also gets: Stop ends a request to a local Ollama server; Mistral through the Custom API or a custom model sends the model name the user set, not "reverse_proxy" or the internal id.
- Saved data: nothing new is stored. A preset with one of these models could be saved before; 0.1.3 to 0.1.6 open it and refuse the send with their old message.
- Scheduled replies: in an open page the new types work, the text-only ones without tools. Android in the background refuses these formats with its existing reason. Left for #3058, because the schedule files belong to #2679 now: a scheduled run of a text-only type still prepares its tools before the request drops them, and no notice says so.
- No real provider was called.

## Group 2: OpenAI Responses, AWS Bedrock Claude, Cohere (merged, PR #3091)

- Deliverable: PR from `claude/limits6b`, base 88a562fe3, "Refs #3056".
- OpenAI Responses is in `PURE_TOOL_FORMATS`: tools, workspaces and sub-tasks work. A run with tools is answered whole and a run without tools streams, because `streamsWithTools` does not name the format: its stream reader does not know `liveRunStream`.
- Bedrock Claude and Cohere are in `TEXT_ONLY_FORMATS`. Cohere requests now take the preset's temperature and sampler values, and the prompt is no longer printed to the console.
- `plainReply` keeps `web_search_preview` out of every Utility, Hybrid and scheduled Responses request. Offering provider web search there needs the MC-17053 warning on the schedule card and a maintainer decision first.
- Scheduled replies: such presets can be armed now. On Android in the background, OpenAI Responses runs (checked with a captured request through the real preparer, mocked, not on a device); Bedrock Claude and Cohere are refused with the existing reasons. No product code under `schedules/` changed; `schedulePrepareCredential.test.ts` did, because it pinned that a Responses preset could not be armed.
- Known, not changed: a Cohere request names no model, in Roleplay either, so Cohere's default model answers whichever one is picked. Naming it could break Roleplay for people on the deprecated Command R and R+ names.
- No real provider was called.

## Group 3: Kobold, Ooba, OpenRouter with the instruct prompt

- Deliverable: PR from `claude/limits6c`, base 645d1cecb, "Refs #3056". With its merge row L2 is done.
- All three are text only. `isOpenRouterInstruct` (`pureToolsGate.ts`) is the one rule for the OpenRouter case; it is a setting, not a format, so `TEXT_ONLY_FORMATS` cannot name it.
- Names: `plainReply` renders the prompt template with "Assistant" and "User" in place of the open character's and the user's name (`applyChatTemplate`, option `plain`). Ooba's stop words come from `getPlainStopStrings`: no name, and "user:" or "Input:" only in upper case, because the normal list would cut code and notes. Stop words the user set go out as written, not parsed.
- With `plain`, the built-in gemma and llama2 templates get neighbouring messages of one role joined: both raise otherwise, gemma on every prompt with a system text. In Roleplay they still raise.
- Roleplay also gets: a streamed OpenRouter instruct reply made of `text` pieces is read; its text was lost before.
- Scheduled replies: Android in the background runs OpenRouter with the instruct prompt (mocked check through the real preparer) and refuses Kobold and Ooba with the existing `format` reason.
- Known: the Kobold and Ooba server addresses are the global settings; an unset one ends the turn with an error. How a real server answers was not tried.

## After this

- Tick L2 in #3056. What stays refused is final (MC-17261). Left for #3058: a scheduled run of a text-only model prepares its tools before the request drops them, and shows no notice.
