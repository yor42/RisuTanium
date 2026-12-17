# #2168 sizing packet: llama.cpp (llama-server) provider

Date 2026-12-18. Source: worktree at origin/main 932479303. MC block 12750-12759. Status: SIZING ONLY; no code until the maintainer picks an option.

## 1. What works today (traced from source)

- llama-server speaks OpenAI chat completions with SSE. The `custom` connection (provider `custom`, key + url, `customModels` rows with `format`) already routes to `LLMFormat.OpenAICompatible` (`modellist.ts` xcustom branch, `request/openAI/requests.ts`). The user types URL `http://host:8080/v1/chat/completions` (or the base with autofill) and the model name. Chat, streaming, abort, tool calls (llama-server `--jinja`) go through the same builder as any OpenAI-compatible host.
- No-key: the builder sends `Authorization: Bearer ` with an empty key (requests.ts ~591). llama-server without `--api-key` ignores it. No change needed.
- Sampling: the custom model parameter list already has temperature, top_p, top_k, min_p, repetition_penalty, frequency/presence penalty, thinking_tokens. Grammar / JSON schema / other llama.cpp fields can be sent through the existing additional-params route (`additionalParams.ts`).
- Connection test: `connectionTest.ts` already GETs `<url>/models` for a custom connection, which is llama-server's `/v1/models`. So health check works when the URL ends in `/v1`.

## 2. What is missing

1. Discoverability: nothing in the add-flow catalog says "llama.cpp"; the user must know to use "Custom endpoint" and what URL to type.
2. Model discovery: no model picker for custom endpoints; the user types the model id (llama-server largely ignores it, serving one model, so low value).
3. Context size from `/props` and reasoning-field mapping (`reasoning_content`): not present; both are nice-to-have, each its own feature.
4. Platform: Android release has `usesCleartextTraffic=false`; plain http to a LAN host depends on the native request path (CHORE-724, MC-1518..1534, merged). Needs a device row to confirm, not a code change in options A/B.

## 3. Options

| | A. Docs only | B. Catalog preset on `custom` (recommended) | C. New first-class provider |
|---|---|---|---|
| Persisted format | none | none (stored as `provider: 'custom'`, url prefilled) | new `ConnectionProvider`, GlobalSlot, slot row, LLMProvider/LLMFormat, request builder |
| .bin / .rtb | untouched | untouched (upstream sees an ordinary custom model; lossless) | new translate rule, settingsFields, key leave-out MC-3074/3076, forward migration MC-350 |
| Touches | help text | `providerCatalog.ts` (entry or preset path), add-flow prefill (URL default `http://127.0.0.1:8080/v1`, no-key hint), `connectionTest` unchanged, tests in `providerCatalog.test.ts`/add flow | everything in B plus connections.ts, slotTable.ts, modellist.ts, request.ts, BotSettings, migrate/binTranslate/rtb round-trip tests |
| Locales | maybe 1-2 keys | 2-4 en.ts keys (label, hint) x 7 locales (MC-058) | 6+ keys x 7 |
| Tier (MC-2746) | 0 | 1 | 2, critical contract (persisted format) -> opus-reviewer |
| Gives | nothing new | discoverable entry + correct URL default + working test button | same as B plus a dedicated slot; upstream cannot read a new provider, so .bin must down-translate to custom anyway |

Optional add-ons to B (each separable, none persisted): model-list discovery from `/v1/models` into a picker (small, Tier 1); `/props` context size (separate ticket); `reasoning_content` display (separate ticket, depends on existing reasoning handling).

## 4. Recommendation

Option B: the OpenAI-compatible route already covers the protocol, so a first-class provider adds persisted-format risk (MC-350, .bin translation) for no request-path gain. Ship a catalog preset that creates an ordinary `custom` connection named "llama.cpp" with the default URL and no key required. Tier 1, one PR, 7 locales, no migration. Verify plain-http LAN reach on the Android release build with a synthetic local mock (device row via the PR's own session).

## 5. Plan if B is approved

1. Catalog: a "llama.cpp" entry in the `local` group that adds a `custom` connection (allowsSeveral stays), prefilled name and URL; default-name uniqueness via `addPrefillName`.
2. UI hint for the key field ("only if started with --api-key") via ui-copy skill; en + 7 locales; localeParity passes.
3. Tests: catalog entry, prefill, resulting connection shape equals a hand-made custom connection, .bin round-trip unchanged (reuse `connectionsRoundTripLiteral`).
4. Optional: model discovery picker (ask).
5. Gates: Tier 1 short in-session plan, independent Gate 2 review, `pnpm check`, targeted vitest.

## 6. Decision needed from the maintainer

Option A / B / C, and whether to include model-list discovery in the same PR.
