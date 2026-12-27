# Stage handoff: #3056 part 4, groups 1 and 2 (L2)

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

## Group 2: OpenAI Responses, AWS Bedrock Claude, Cohere

- Deliverable: PR from `claude/limits6b`, base 88a562fe3, "Refs #3056".
- OpenAI Responses is in `PURE_TOOL_FORMATS`: tools, workspaces and sub-tasks work. A run with tools is answered whole and a run without tools streams, because `streamsWithTools` does not name the format: its stream reader does not know `liveRunStream`.
- Bedrock Claude and Cohere are in `TEXT_ONLY_FORMATS`. Cohere requests now take the preset's temperature and sampler values, and the prompt is no longer printed to the console.
- `plainReply` keeps `web_search_preview` out of every Utility, Hybrid and scheduled Responses request. Offering provider web search there needs the MC-17053 warning on the schedule card and a maintainer decision first.
- Scheduled replies: such presets can be armed now. On Android in the background, OpenAI Responses runs (checked with a captured request through the real preparer, mocked, not on a device); Bedrock Claude and Cohere are refused with the existing reasons. No product code under `schedules/` changed; `schedulePrepareCredential.test.ts` did, because it pinned that a Responses preset could not be armed.
- Known, not changed: a Cohere request names no model, in Roleplay either, so Cohere's default model answers whichever one is picked. Naming it could break Roleplay for people on the deprecated Command R and R+ names.
- No real provider was called.

## Next: group 3 (Kobold, Ooba, OpenRouter with the instruct prompt), all text only

- A custom template can print the name of the open character (`risu_char`), and `getStopStrings` contains the user's name, so `plainReply` must blank both there.
- For each: rows in `utilityModelTypes.test.ts`, `interceptorSkip.test.ts` and `utilityFormatsCovered.test.ts`, and the new names in `refusalFormat` (8 locales). Tests that need a refused type use Kobold now (`utilityConversation`, `UtilityScreen`, `schedulePrepareCredential`): pick one that MC-17261 keeps refused, such as Horde.
- After its merge, tick L2 in #3056.
