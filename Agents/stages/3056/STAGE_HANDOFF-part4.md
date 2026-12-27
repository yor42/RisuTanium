# Stage handoff: #3056 part 4, group 1 (L2: NanoGPT, Ollama, Mistral)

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

## Next: group 2 (the services the maintainer uses: OpenAI Responses, Bedrock Claude, Cohere)

- Responses: `buildResponsesBody` already takes the preset's temperature and overrides, `noJsonSchema` and `plainReply`. Left: add the format to `UTILITY_FORMATS` and `PURE_TOOL_FORMATS`, check the tool loop unstreamed, and decide whether `streamsWithTools` may name it (its stream reader does not know `liveRunStream`).
- Bedrock Claude: text only; the shared Claude builder already takes the temperature. Check the plugin guard: the request carries the run's signal.
- Cohere: text only; pass the temperature and overrides, and remove the `console.log` of the request body.
- For each: rows in `utilityModelTypes.test.ts`, `interceptorSkip.test.ts` and `utilityFormatsCovered.test.ts`, and the new names in `refusalFormat` (8 locales).
- Group 3 after that: Kobold, Ooba, OpenRouter with the instruct prompt. A custom template can print the name of the open character (`risu_char`), so `plainReply` must blank it there.
