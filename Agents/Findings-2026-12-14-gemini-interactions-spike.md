# Spike #2079: Gemini Interactions API `system_input` for mid-turn system messages (2026-12-14)

Read-only spike; no application code, no provider call, no key. Refs #2079. Follows `Agents/Findings-2026-12-14-provider-api-gaps.md` row 10 and section 3. Base: origin/main 23c2194ea (includes #2075).

Confidence labels: **DOC** = stated by the cited page on 2026-12-14; **CODE** = read in the repo at 23c2194ea; **INFER** = my inference from the above; **UNVERIFIED** = not stated by any page read and not testable without a key.

## Recommendation: LATER (do not build now)

Reasons, short: Preview (AI Studio and Vertex both label it Preview), a whole second request/stream/usage/tool stack for one capability, the catalog does not even hold the three AI Studio models, and the cheaper Anthropic row (#2077) buys the same mid-turn authority on a stable API. Revisit when `system_input` reaches GA, when `generateContent` gains it, or when a maintainer key plus a Gemini 4 device row make the cache gain measurable. Section 6 lists what the maintainer decides.

## 1. Current docs (all accessed 2026-12-14)

Sources, fetched as the sites' own `.md.txt` renditions: [mid-conversation-instructions](https://ai.google.dev/gemini-api/docs/mid-conversation-instructions), [interactions overview](https://ai.google.dev/gemini-api/docs/interactions-overview), [Interactions API reference](https://ai.google.dev/api/interactions-api), [streaming](https://ai.google.dev/gemini-api/docs/streaming), [text-generation](https://ai.google.dev/gemini-api/docs/text-generation), [Vertex Interactions overview](https://docs.cloud.google.com/gemini/platform/models/capabilities/interactions), [Vertex developer guide](https://docs.cloud.google.com/gemini/platform/models/capabilities/interactions/developer-guide). No page carries a revision date; the access date is the only date.

### 1.1 Request shape, AI Studio (DOC)

- `POST https://generativelanguage.googleapis.com/v1beta/interactions`, header `x-goog-api-key: <key>` (the key is a header, not the `?key=` query Risu uses for `generateContent`), `Content-Type: application/json`. The text-generation and thinking pages' curl samples add `Api-Revision: 2026-05-20`; the mid-conversation page's curl samples do not. Whether the revision header is required: UNVERIFIED.
- Stateless body (the only shape Risu would use, because Risu's chat history is the source of truth):
  `{"model":"gemini-4-hydrogen","store":false,"system_instruction":"...","input":[{"type":"user_input","content":[{"type":"text","text":"..."}]},{"type":"model_output","content":[...]},{"type":"system_input","content":[{"type":"text","text":"..."}]},{"type":"user_input","content":[...]}]}`.
  `input` accepts a string, a Content array or a Step array; `system_instruction` is a plain string. With `store:false` the client passes the full step array every turn; `previous_interaction_id` then returns 400.
- Rules, each a 400 if broken (DOC): `system_input` directly before a `user_input`; at most one per turn; never alone or in the same request as a `function_result` (any order, including with a synthetic `user_input`); text only in `content`; `content` may be omitted only when the step adds or removes tools.
- Stateless history rules (DOC): append every model-generated step unchanged (including `thought` signatures, `function_call`, `model_output`); keep prior `function_result` and `system_input` steps; the original top-level `tools` list must be passed on every request.
- Extra capability beyond the survey (DOC): `system_input.added_tools` / `removed_tools` (custom `function` tools only) change the tool list without invalidating the cached prefix. Rules: removed before added; removing an inactive name or re-adding an active one is 400; tools added mid-turn must not be redeclared in top-level `tools`.
- Models (DOC, AI Studio page): `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`; other models 400. Not supported on `agent` interactions; `generateContent` does not support it.
- Limitations (DOC): no single-turn scope (each `system_input` stays in context forever and cannot be removed); a later conflicting one wins by recency; `tool_choice` applies only to the initial `tools` list; Preview, requires `v1beta`, "API surface may change before general availability".
- Authority (DOC, Vertex page): a `system_input` carries system-instruction authority and takes precedence over `user_input`; the doc calls it steering, not access control.

### 1.2 Streaming (DOC, streaming page and reference)

`stream:true` in the body (not `?alt=sse`, not a different path). The response is SSE with named events, each `data:` line a JSON object carrying `event_type`:

```
event: interaction.created        data: {"interaction":{"id":"v1_..","status":"in_progress","model":"gemini-4-hydrogen"},"event_type":"interaction.created"}
event: interaction.status_update  data: {"interaction_id":"v1_..","status":"in_progress",...}
event: step.start                 data: {"index":0,"step":{"type":"thought"},"event_type":"step.start"}
event: step.delta                 data: {"index":0,"delta":{"type":"thought_signature","signature":".."},...}
event: step.stop                  data: {"index":0,"event_type":"step.stop"}            (may carry "usage" and "step_usage")
event: step.start                 data: {"index":1,"step":{"type":"model_output"},...}
event: step.delta                 data: {"index":1,"delta":{"type":"text","text":".."},...}
event: step.start                 data: {"index":2,"step":{"type":"function_call","id":"..","name":"..","arguments":{}},...}
event: step.delta                 data: {"index":2,"delta":{"type":"arguments_delta","arguments":"{\"q\":"},...}   (accumulate strings)
event: interaction.completed      data: {"interaction":{"id":"..","status":"completed","usage":{...}},...}
event: done                       data: [DONE]
```

- Delta types: `text`, `image`, `audio` (model_output); `thought_signature`, `thought_summary` (thought; summaries only when `thinking_summaries` is enabled); `arguments_delta` (function_call).
- Interaction statuses: `in_progress`, `requires_action` (a `function_call` is pending), `completed`, `failed`, `cancelled`, `incomplete` (for example max tokens).
- Usage: `total_input_tokens`, `total_output_tokens`, `total_cached_tokens`, `total_thought_tokens`, `total_tool_use_tokens`, `total_tokens`, plus per-modality breakdowns; cumulative at `step.stop` (`usage`) and final on `interaction.completed`. This is a different shape from `usageMetadata` (`promptTokenCount`, ...), so `parseGoogleUsage` does not apply as is (INFER from CODE `usage/usageParse`, not opened in detail).
- Error in a stream: an `error` event `{"event_type":"error","error":{"code":"<string>","message":".."}}` (DOC). The HTTP-level error body shape for 400/429/safety blocks: NOT STATED on the pages read.
- Resume/background: `event_id` tokens exist for resuming a stored stream; `background=true` needs `store=true` (DOC); `cancel` by id is listed only for stored interactions on the Vertex table (INFER for AI Studio); a stateless stream cannot be fetched or cancelled by id afterwards (DOC), so abort is a client-side fetch abort (server-side billing after abort UNVERIFIED).

### 1.3 Differences from `generateContent` that Risu's current Gemini path assumes (DOC unless noted)

| Concern | `generateContent` (Risu today, CODE) | Interactions |
|---|---|---|
| Endpoint | `models/<id>:(stream)generateContent`, `?key=`, `alt=sse` | `/v1beta/interactions`, header key, `stream` in body |
| Conversation | `contents[{role,parts}]` | `input` Step array (`user_input`, `model_output`, `thought`, `function_call`, `function_result`, `system_input`) |
| System | `systemInstruction.parts[].text` | `system_instruction` string + `system_input` steps |
| Thinking | `generationConfig.thinkingConfig` (`thinkingLevel`, `includeThoughts`) | `generation_config.thinking_level`, `thinking_summaries`; thought step with `signature` and optional `summary` |
| Tools | `tools.functionDeclarations`, `functionCall`/`functionResponse` parts | flat `{type:"function",name,description,parameters}`; `function_call`/`function_result` steps with `call_id` |
| Safety | `safetySettings` `HARM_CATEGORY_*`/`BLOCK_NONE`/`OFF` (Risu `uncensoredCatagory`) | `safety_settings` `{type: hate_speech|dangerous_content|harassment|sexually_explicit|jailbreak, threshold: block_low_and_above|block_medium_and_above|block_only_high|off}`; no civic-integrity category listed |
| Usage | `usageMetadata` | `usage.total_*` |
| Multimodal in | `inlineData`/`fileData` parts | `Content` items `image`, `audio`, ... (exact field names for inline bytes not read: UNVERIFIED) |

### 1.4 Vertex (DOC for the claims, UNVERIFIED for the Risu path)

- The Vertex overview and developer guide state that **all Gemini 4 models, "including gemini-4-neon, gemini-4-carbon, gemini-4-hydrogen and gemini-4-argon"**, support `system_input` (Preview, Pre-GA terms). This corrects the survey's "UNVERIFIED": Vertex support is stated. It also adds `gemini-4-argon`, which Risu already has in the catalog; the AI Studio page lists only three models and not Argon (a doc difference to confirm, not assume equal).
- REST: `POST https://aiplatform.googleapis.com/v1/projects/<P>/locations/global/interactions` with `Authorization: Bearer <ADC token>` for general interactions; the `system_input` REST example uses `/v1beta1/` and `store:true` with `previous_interaction_id`. A stateless (`store:false`) `system_input` example on Vertex REST is NOT STATED. Endpoints: `global`, plus `us`/`eu` multi-region (`aiplatform.us.rep.googleapis.com`); single regions (for example `us-central1`, which Risu's `vertexRegion` may hold) are not supported (DOC). `x-goog-api-key` is also accepted on the Vertex URL (express mode, DOC), which is how Risu's existing Vertex API-key path would map (INFER).

## 2. How Risu would route (CODE unless noted)

### 2.1 Where it plugs in

- `request.ts` dispatches `LLMFormat.VertexAIGemini` and `LLMFormat.GoogleCloud` to `requestGoogleCloudVertex` (`google.ts`). `reformater()` (`request.ts`, called once before dispatch) turns mid-conversation system blocks into `system: ` user text by default (`db.systemContentReplacement`/`systemRoleReplacement` can change the text and role) unless the model has `hasFullSystemPrompt` (`hasFirstSystemPrompt` only lifts the leading run). Google models use `hasFirstSystemPrompt`, so a mid block reaches `google.ts` as user text and the `chat.role === 'system'` branch in `google.ts` is mostly unreachable.
- A flagged model (new flag, for example `geminiSystemInput`) would make `reformater` keep mid blocks as `role:'system'` (merged), and a new builder next to `google.ts` (`requestGoogleInteractions`) would map `OpenAIChat[]` to steps. Option: route by flag inside `requestGoogleCloudVertex` rather than a new `LLMFormat` (a new format ripples through `formatOwnsReply`, tokenizer, key-pool and the model picker).
- Catalog gap: `src/ts/model/providers/google.ts` holds only `gemini-4-argon` among Gemini 4 ids; carbon, neon and hydrogen are absent. So the AI Studio-listed models need catalog entries first (row 1-3 of the survey), and Argon on AI Studio is unlisted for `system_input` by that page.

### 2.2 What is reusable vs new

- Reusable: key resolution and rotation (`limitedField`, `sendArgKey`), Vertex token acquisition (`vertexToken`), abort via `arg.abortSignal`, `fetchNative` call shape, `saveInlayedSignature`, `previewBody`, `applyAdditionalParameters`, `getAdditionalParameters`.
- New (each is a separate piece of code and test): the step-array builder and its rule fallbacks; the Interactions SSE reader (`step.start`/`step.delta`/`step.stop`) producing `StreamResponseChunk` (a new twin of `geminiStreamTransform.ts`, 275 lines today); the `arguments_delta` accumulator and the `function_call` to tool-loop adaptor (today `wrapToolStream`, `google.ts`, about 240 lines, re-sends a `contents` body with `functionResponse`; the Interactions loop re-sends `input` steps and must keep `thought` signatures and the original `tools`); a usage parser for `usage.total_*`; safety mapping (different enum, no `uncensoredCatagory` reuse); `thinking_level`/`thinking_summaries` mapping; the non-stream response parser (`steps[]`, not `candidates[]`); error mapping.

### 2.3 Reply-ownership contracts (MC-2328, MC-3556, MC-3674; searched Agents/Decision-Index.md, Maintainer-Context.md, Agents/stages/514)

- MC-2328: the first native-owned build was OpenAI-compatible chat only; Responses, Anthropic, Google followed one at a time. MC-3556: #514 is not done until OpenAI chat, Responses, Anthropic and Gemini streams are all native-owned; non-stream ownership stays OpenAI-compatible only. MC-3674 (PQ3): Android owns streaming replies for Anthropic, Responses, Gemini API and Vertex Gemini; Claude 2.x legacy, Bedrock, NanoGPT, Mistral and Ollama stay page-owned.
- `formatOwnsReply(format, streaming)` (`request.ts`) returns true for `GoogleCloud` and `VertexAIGemini` when streaming. A flag-routed Interactions request inside the same format would therefore be offered ownership automatically, with a read rule that does not match its bytes. The Rust side is byte-oriented and format-agnostic (no provider strings in `reply_store.rs` / `reply_notice.rs`; CODE grep), but the page's reader, the stored blob (`blob.ts` kind `gemini-stream` with its frozen fixture) and the replay (`streamReplay.ts`) are per kind. So there are two coherent options, and the choice is a maintainer-visible contract decision:
  1. **Owned**: add a new additive parse kind (for example `gemini-interactions-stream`) to `blob.ts` (additive under page version 1 per its own comment; an older page lists it unreadable and keeps it), `streamReplay.ts`, `ownedStream.ts`/`google.ts` binding, with its own fixture and replay-parity test. No Rust change expected (MC-350 held in #514 S4), but "expected" is INFER until a Gate 1 trace.
  2. **Page-owned**: make `formatOwnsReply` false for the flagged model. Cheaper, but a killed or backgrounded page loses the reply as it did before #514, which is a regression from the contract the maintainer chose for Gemini (MC-3556). I would not do this without asking.
- #514 invariants that carry over to any second Gemini stream format (from `Agents/stages/514/STAGE_HANDOFF.md`): an attempt that will not be the reply is retired (awaited) before any later request of the send (failed head, key rotation, overload refetch, Gemini fallback, tool round); every later request is unowned; one read rule per request shared by the stored blob and the live reader; an in-band error in a 200 stream behaves like non-stream (MC-3557). The Interactions tool loop (each `function_result` round is another request) and `fallBackGemini` re-request would have to honour these, which is why this is a critical-contract change (durability/commit order and persisted blob kind), requiring `opus-reviewer` and device rows, not a routine edit.
- Usage/cancel/abort: usage reporting via `arg.usageMeter` fits (a different parser feeding the same `onUsage`); abort fits (`arg.abortSignal` into `fetchNative`); no server-side cancel is available in stateless mode, so abort ends the read only (DOC + INFER). Key rotation/limit mapping (`limitedField`) works on HTTP status only, so Interactions 429s work only if they use the same statuses (UNVERIFIED).
- Existing path stays: non-flag Gemini models keep `generateContent` untouched; the flag gates the whole new path, so the other 40+ Gemini ids are unaffected (guarded by `request.allSystem.test.ts`).

## 3. Fixture-based feasibility check (no key, no network)

Script (kept outside the repo at `%TEMP%\risu-b715\interactions-2079\fixture.mjs`, not committed): a request-builder sketch, a validator that encodes the documented 400 rules, a mock SSE producer using the documented event names and payloads, and an incremental parser. `node fixture.mjs` result: **OK**.

What it proved (INFER-level, because the mock is built from the docs, so it proves the design is internally consistent, not that Google accepts it):
- History `[sys0, user, model, sys1, sys1b, user]` builds `system_instruction = sys0` and `input = [user_input, model_output, system_input("sys1\n\nsys1b"), user_input]`; the validator accepts it.
- Fallbacks: a system block next to a `function_result`, or with no following user turn, degrades to today's `system: ` user text and still passes the validator; the documented bad shapes (lone `system_input`, non-text content) are rejected by the validator.
- The SSE reader folds `thought_summary`, `thought_signature`, `text` (including an emoji split across 1-byte chunks), `arguments_delta` accumulation, usage and `requires_action` status identically at chunk sizes 1, 2, 3, 7, 64 and whole; an `error` event is surfaced. It also exposes one design fact: thought signatures arrive as a standalone thought step, not attached to a text part as in `generateContent`, so the inlay-token placement (`geminiStreamTransform` places the token in the text) needs a new placement rule.

What it did not and cannot prove: real API acceptance, the real 400 body shapes, safety-block shape, the Api-Revision requirement, the Vertex stateless `system_input` request, inline multimodal field names, implicit-cache hit behaviour (the whole reason for the feature).

## 4. Size, risks, test plan

**Size: L** (survey said L; the code agrees). Files, if built: new `requestGoogleInteractions` + builder + SSE transform + usage parser + tool loop (3 to 4 new files in `process/request/`), edits to `request.ts` (reformater/format-owns), `google.ts` (route), `model/types.ts` + a flag block + 3 catalog entries, `nativeReply/blob.ts` + `streamReplay.ts` + a blob fixture (if owned), `en.ts` + 7 locales for any user-visible setting (localeParity), plus tests and device rows. Roughly 8 to 12 files and a Gate 1 with a critical-contract review.

Risks: Preview API churn (the page says the surface may change before GA); only three (AI Studio) or four (Vertex) models; one more format to keep in the owned-stream recovery path (a recovered blob read by a later build must stay readable: MC-350); thought-signature and inlay placement; tool loop correctness (a documented 400 if the loop is mishandled); the benefit depends on implicit caching and Risu's real prompt shape (Risu rebuilds the full prompt each turn with lorebook and memory insertions, which often changes the prefix anyway: INFER, not measured).

Test plan (all key-less; real acceptance needs a maintainer key plus a PC/device row): builder golden bodies per rule and fallback; reformater flag/no-flag guard; recorded-transcript stream tests in the `streamTransformEquivalence.test.ts` style and a replay-parity test against the live reader (the #514 one-read-rule invariant); blob fixture test for the new kind; owned-stream retire-order tests for key rotation, failed head and the tool round; non-flag Gemini regression via `request.allSystem.test.ts`; `pnpm check`.

## 5. Comparison with #2077 (Anthropic mid-conversation system messages, open)

Anthropic's survey row is a request-shaping change inside the existing `anthropic.ts` stream (S/M, no new stream format, no ownership change: MC-3674 already owns that stream). The Gemini row is L with a second stream format and a new blob kind. Both address the same user concern (a mid-conversation block degraded to user text, and prompt-cache preservation). #2077 buys it for Claude today on a non-Preview path; Gemini would cover three or four preview models.

## 6. What the maintainer decides (nothing is decided here; no MC entry written because no ruling was requested)

1. Build a Preview-only, Gemini 4-only feature at all, or wait for GA or for `generateContent` support? (Recommendation: wait.)
2. If built: owned (new blob kind, the contract-faithful option) or page-owned (cheaper, regresses MC-3556 for those models)?
3. Scope: text `system_input` only, or also `added_tools`/`removed_tools` (a larger surface, and a different feature: dynamic tool lists)?
4. Vertex in the first build, or AI Studio only? Vertex needs the `v1`/`v1beta1` URL, ADC Bearer or express key, and global/us/eu-only endpoints (no single regions), which Risu's `vertexRegion` setting can violate.
5. Priority versus #2077 and the catalog gaps (carbon/neon/hydrogen missing; Argon on AI Studio unlisted for `system_input`).

## 7. Method and limits

Docs were fetched directly (public, read-only HTTP GET of the sites' `.md.txt` pages; no provider API, key or RisuAI/Realm service was contacted); the `web-fetch` agent could not be used because the dispatch controller rejects it as an unregistrable role, so no Agent dispatch was made for the fetch. Code claims are from the worktree at 23c2194ea. A doc-verifier check on the consequential claims is recorded in `Agents/stages/2079/STAGE_HANDOFF.md`.
