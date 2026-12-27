# Sizing: more model types in Utility and Hybrid (#3056 part 4, row L2)

Read from the code at c13c1c53d on 2026-12-27. Nothing was run and no provider was called; how a real service answers is unknown. Decision: MC-17080 (amends MC-934 Q4 and MC-12880).

## How a type is refused today

- `utilityRefusal` (`utilityConversation.svelte.ts`) allows four formats: OpenAI-compatible, Anthropic, Google and Vertex, plus plugin models. Everything else gets `refusalFormat`. OpenRouter with the instruct prompt has its own refusal.
- The Custom API is judged by its chosen format, a custom model by its own.
- `resolvePresetCopy` calls the same check, so a send, Compact now, the screen and scheduled replies all agree.

## True for every type

- **Images:** Utility and Hybrid send none in any format, so no type loses them.
- **Prefill:** not used by Utility.
- **Compaction and token counts:** they need a normal text reply and use the app's tokenizer, not the model's. Compaction by itself starts only when the context size of the model is known; Compact now always works.
- **Stored tool calls:** `requestChatDataByFormat` writes a call of an undeclared tool as plain text (#3075). A type without tools therefore gets text, never a tool block.
- **No tools:** plugin models already run "tool-free" (`toolFree`): nothing is offered or registered, and one notice says so. A text-only type can use the same path.
- **Auto-approve check:** it uses its own judge model. That model must be OpenAI-compatible (NanoGPT also works). A text-only type makes no tool calls, so nothing needs approval.
- **Scheduled replies in an open page:** they use the same check and the same request code, so a new type works there without a change to the schedule files. A text-only type runs without tools. **On Android in the background**, `schedulePrepare.ts` refuses every format but OpenAI-compatible, Responses, Google and Anthropic, with a reason. That stays; it belongs to #3058.

## The types

"Own temperature": whether the temperature of the preset reaches the request.

| Type | Conversation as it is | Tool loop | Streams | What needs work | Size |
|---|---|---|---|---|---|
| NanoGPT | yes, same builder as OpenAI | yes | yes | allow it; own temperature already works | very small |
| Ollama, local | yes, roles kept | no | yes | Stop does not reach the local server; an unstreamed reply is cut at "system:" or "username:" | small |
| Ollama Cloud | yes; four request formats by setting | three of the four, but start as text only | yes | as local for the Ollama format; the other three use shared builders | small |
| Mistral | yes; system text after the first is joined to the user's | no | no | own temperature is ignored | small |
| Cohere | yes; first system text is the preamble | no | no | own temperature is ignored; logs the whole request to the console | small |
| OpenAI Responses | yes | yes | yes | own temperature, own effort and the "no JSON schema" mark are ignored; the web search switch of the main chat would apply | medium |
| AWS Bedrock Claude | yes, same builder as Claude | no | yes | allow it as text only; own temperature already works | small |
| OpenRouter with instruct prompt | as one text, by the chosen template | no in practice | yes | a custom template can print the name of the open character | small to medium |
| Kobold | as one text, by template | no | no | same name problem; own temperature ignored | small to medium |
| Ooba | as one text, by template | no | no | same; stop words contain the user name | small to medium |
| Mancer (old Ooba) | as one text, by template | no | web socket | same; ignores temperature and length of the preset; cuts replies at names | medium |
| Horde | as one text, by template | no | no, polls | same; ignores temperature and length; Stop does not end the polling; strangers' computers read the prompt | medium |
| WebLLM (in the browser) | as one text, by template | no | no | same; the listed models are tiny test models | medium |
| NovelAI (Clio, Kayra) | story text with character names | no | no | needs a prompt of its own without names; story models that do not follow instructions | medium to large |
| NovelList | Japanese story text with names | no | no | as NovelAI, and the reply comes as a list of speakers that Utility cannot store | large |
| OpenAI legacy instruct | "## User" blocks | no | no | no model in the list uses it; fixed model name; replies stop at "User:" | not worth it |
| Echo | ignores it | no | no | test model that returns a fixed text | not worth it |

Not reachable from the model list: Anthropic legacy, NanoGPT Responses, NanoGPT Messages, NanoGPT Legacy.

## Proposed groups, one PR each

1. **NanoGPT (with tools), Ollama local and cloud, Mistral** (text only). Cheapest, and the most likely to be used.
2. **OpenAI Responses (with tools), Bedrock Claude, Cohere** (the last two text only).
3. **Kobold, Ooba and OpenRouter with the instruct prompt** (text only), after names are kept out of the template.
4. **Not worth it:** NovelAI, NovelList, Horde, WebLLM, Mancer, legacy instruct, Echo. They keep a clear refusal.

Way round that exists today for Ollama, Kobold and Ooba: the Custom API with the server's OpenAI-compatible address.
