# Emotion classifier evaluation (#976): harness delivered, model numbers pending

Date: 2026-11-29. Ticket session `claude/976-emotion-harness`. Evidence base: `origin/main` at `e9c732067`, no dirty application files; harness at `Agents/Tools/emotion-eval/`.

## Status

The harness is built and its plumbing is proven (`node Agents/Tools/emotion-eval/selftest.mjs`, offline mock). **No real accuracy, latency or cost number exists yet.** This PC has no local LLM server (no Ollama, llama.cpp or LM Studio on the path or listening on 11434/1234) and no cached embedding model, and the session may not read or store a key. A run needs either a local OpenAI-compatible server or a maintainer-supplied key; the numbers below are filled in from that run. The mock's output is not a result: it looks up the harness's own cue sentences.

Results table (to fill from `run.mjs`; hardware is a best-case lower bound):

| method | label set | n | acc | clean | shift | p50 ms | p95 ms | in tok | out tok | $/turn |
|---|---|---|---|---|---|---|---|---|---|---|
| C2-submodel | basic7 / custom6 / goemo28 | pending | | | | | | | | |
| C1-embedding | basic7 / custom6 / goemo28 | pending | | | | | | | | |
| constrained-last1/2/3 | basic7 / custom6 / goemo28 | pending | | | | | | | | |
| decision (Microsoft-Decision-1.1, Jev 1.14) | needs `OPENROUTER_API_KEY` and `--spend-ok` | pending | | | | | | | | |

## Unknowns settled by reading the code (not by running)

Each is a source read on `origin/main`, `file` names the evidence; none was exercised at runtime.

1. **MCP tool schemas reach the 'emotion' request.** `requestChatData` (`src/ts/process/request/request.ts`, around the `let tools = arg.tools` block) calls `getTools(arg.subject)` whenever the caller passes no `tools`, and the emotion call in `index.svelte.ts` passes none. `openAI/requests.ts` then writes `body.tools` from them. So with an MCP server enabled for the subject, every emotion request carries the full tool list as extra input tokens. Unverified: how many tokens a typical tool list adds (not measured), and whether per-subject selection (`activityUrlsOf`) usually empties it.
2. **Structured output already exists in the OpenAI-format path.** `openAI/requests.ts` sets `response_format: { type: 'json_schema', ... }` when `arg.schema` is given (a string schema) and the model does not carry `LLMFlags.noStructuredOutput`. An enum schema for the emotion call therefore needs no new provider code for OpenAI-format models; the emotion call just does not pass `schema` today. Other provider adapters were not checked for an equivalent. `logprobs` is not used anywhere under `src/ts/process/request`.
3. **Lead (not run): the global JSON schema can reach the emotion call.** The same condition is `(db.jsonSchemaEnabled || arg.schema) && !arg.noJsonSchema`. The emotion call passes neither `schema` nor `noJsonSchema`, so with `jsonSchemaEnabled` on, the chat's global schema would be attached to a request that expects one word. Needs a runtime check before it is called a bug.
4. **Per-slot OpenRouter model id: not possible as built.** `openAI/requests.ts` reads one `db.openrouterRequestModel` for the `openrouter` model; the aux slot (`auxSlotModel`, `seperateModels.emotion`) selects a model name for a slot, but the OpenRouter request id is the single global one. Confirmed by reading `requests.ts` lines near 220 and 372; no slot-specific lookup exists.
5. **Upstream on an unknown `emotionProcesser` value.** Upstream `index.svelte.ts` (`upstream/main`) tests `DBState.db.emotionProcesser === 'embedding'` and otherwise runs the submodel path, same as this fork; `database.svelte.ts` defaults it to `'submodel'` with `??=`. An unknown value therefore behaves as `submodel` upstream. (A value this fork adds would still need the `.bin`/`.rtb` handling decided separately; out of scope here.)

## Method notes and limits

See `Agents/Tools/emotion-eval/README.md`, "Limitations". Notably: C2 here omits `logit_bias`; C1 uses the endpoint you give it, not the app's local `multiE5Small`; the corpus is short and hand-written, so absolute accuracy is optimistic and only the ordering of methods is informative. `constrained-last1` can cut a two-sentence cue in half (the mock shows it), so compare N=1,2,3.

## To finish #976

1. Maintainer supplies either a local OpenAI-compatible server (chat and embeddings) or a key in an environment variable (never in the repo or a message); run the README command.
2. Maintainer sets `OPENROUTER_API_KEY` for the decision leg. The request shape is verified against OpenRouter's Decisions guide (2026-11-29); the leg defaults to a dry run and needs `--spend-ok`.
3. Fill the table above with the measured values and the hardware line from the report JSON.
