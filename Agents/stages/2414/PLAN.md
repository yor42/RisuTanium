STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2414 plan r2: /api/env-secret stops returning values; `${NAME}` resolves server-side

Snapshot: worktree envsecret, HEAD c1ae63c43. Read-only, no tests run. Inputs: PLAN.md (r1), GATE1-1.md, Agents/mc/envsecret.md (MC-14200..14208), Agents/stages/2414/INVESTIGATION.md.

## Summary
- **Server.** `/api/env-secret` answers a uniform 404. `/proxy`, `/proxy2` and the stream jobs substitute whole `${NAME}` header and query values, using the tripwire grammar.
  - Substitution runs only after the URL parses.
  - It fails closed with a coded 400 and no upstream I/O.
- **Page (F2(a)).** On Node, `resolveSecret` throws `unsupported`. `resolveSecretForProxy` returns a nonce token, and only the secretKey helpers and the proxied direct callers use it. A missed or bare-fetch site therefore fails closed without being edited.
  - Helper consumers that do not proxy (Horde, Bedrock, OpenRouter `risu/free`) use `inPageKey`.
  - Only the page's proxy transports restore `${NAME}`, on a copy, after the tripwire.
  - `globalFetch` returns a coded failure as a result; `fetchNative` throws it.
- MC-14205..14208 are built in. Only OQ-8 (the chat retry for a non-streaming coded failure) is open; it does not block S1 or S2.
- Tier 2, critical contract (security enforcement) → opus-reviewer. There is no persisted-format change.

## Requirements and scope
**R1 Route** (MC-14200, MC-14204), server.cjs:1639-1656
- Keeps `authBeforeBody(checkAuth)` and `checkAuth`.
- Every authorized call gets `404 {"error":"unavailable"}` with `Cache-Control: no-store`, byte-identical for any body.
- Reads no environment. The unauthorized path is unchanged.

**R2 Substitution** (MC-14200, MC-14201)
- A pure module, server/node/envSecretRef.cjs, runs from `reverseProxyFunc`, `reverseProxyFunc_get` (1475-1509) and job create (1572-1637), before any I/O or job.
- **Headers:** on the `sanitizeOutboundHeaders` output (proxyPolicy.cjs:265-315). A trimmed value `<scheme>? ${NAME}` is substituted, where scheme is `Bearer|DeepL-Auth-Key|Key|Token`, case-insensitive, followed by whitespace. This is `referenceInValue` (secretRef.ts:235-238). Only the `${NAME}` substring is replaced.
- **Query:** the text after the first `?` up to `#`, split on `&`. Each piece's value is decoded as `URLSearchParams` decodes. A match is replaced with `encodeURIComponent(value)`. Path, userinfo and fragment are never touched.
- **Order on `/proxy` and `/proxy2`:**
  1. `readProxyRequest` (1431-1473).
  2. `new URL(urlParam)`. If it fails: no substitution and no environment read; the request continues to the existing gate, which answers 400.
  3. Substitute the headers and the query of `url.href`.
  4. `forwardProxyRequest`, whose `requestChecked` runs `gateProxyUrl` (938-955).
- **Order on jobs:** the gate first (1580), then substitution of the normalised string and of the headers from 1610.
- A query-only substitution cannot change scheme, host or port, so the policy result does not depend on it.
- `/proxy` GET without `risu-header` takes the browser's own headers (1449-1458), and substitution applies to whatever the sanitizer keeps. Only an authenticated raw client reaches this, which is within MC-14201.

**R3 Fail closed**
- A name substitutes only when all of these hold:
  - `isResolvableEnvName` (826-834);
  - the trimmed environment value is non-empty and has no control characters;
  - the header passes `http.validateHeaderValue`.
- If any reference fails: `400 {"error":"Secret reference unavailable","code":"SECRET_REF_UNAVAILABLE","name":NAME}` plus `risu-secret-ref-error: unavailable`. No connection, no job, and the same answer for every reason.
- A `${...}` outside the grammar is forwarded unchanged (OQ-6 A).

**R4 Redirects** (OQ-5)
- Location is never substituted.
- On a cross-origin hop, `requestChecked` (1021-1077) drops every header name that carried a substitution, as well as `CROSS_ORIGIN_CREDENTIAL_HEADERS` (922).
- No query refusal and no 502: the next hop's URL is the Location.

**R5 Non-disclosure**
- No server answer carries a substituted value: status, headers, body, policy, timeout, job create or job error.
- Neither does stdout or stderr; the handler at 3267-3278 logs only the name and the message.
- Upstream echo is accepted (MC-14203).
- `proxyResponseHeaders` (1116-1130) drops an upstream `risu-secret-ref-error`.

**R6 Page resolution** (F2(a), secretRef.ts)
- `resolveSecret`:
  - non-reference and Tauri: unchanged;
  - Node (`isNodeServer && !isTauri`): throws `SecretRefError(name,'unsupported')` with no network call. The Node `readEnv` branch (74-92) and its `/api/env-secret` POST are removed;
  - plain web: unchanged (`unsupported`).
- `resolveSecretForProxy`: the same, except on Node it returns `risu-deferred-<32-hex nonce>-<NAME>` and calls `registerSensitive(token,'${NAME}')` each time.
  - The nonce comes from `crypto.getRandomValues`, is created lazily and is never exported.
- New exports:
  - `deferredSecretName(v)`, which checks the nonce;
  - `restoreDeferred(headers,url)`, which returns copies or throws `unsupported`;
  - `inPageKey(v)`, which throws `unsupported` on a current token.
- Tripwire: semantics are unchanged with one addition. When `new URL(url)` fails, the check also scans the raw query pieces (the R2 algorithm, after removing ASCII tab/LF/CR as WHATWG does) instead of returning (256-259).
  - This is a design choice. It affects only URLs no transport can send, and it closes a browser vs. Node parser divergence (F5).

**R7 Transport** (MC-14205, MC-14208)
- A request carrying a current token goes only to `fetchWithProxy` (globalApi.svelte.ts:2094-2132), the `fetchNative` `/proxy2` branch (3504-3520) or `fetchViaProxyJobWs` (2883-2916).
- Restoration runs after the tripwire (1826, 3100), on a copy; `arg` is never mutated.
- A token must be a whole header value (an optional scheme is allowed) or a whole query value. Anywhere else, including the body or the path → `unsupported`, nothing sent.
- **`globalFetch`:**
  - a token on the plain-fetch or userscript route → `unsupported`;
  - it never throws (F3); the catch-all at 1892-1894 turns that into a result.
- **`fetchNative`:**
  - with a token, forces `throughProxy` (3140-3148), gated `isNodeServer && !isTauri`;
  - a SecretRefError from a job does not fall back to `/proxy2` (3499-3501).
- **Coded answer** (status 400 plus the header, naming a reference this request carried):
  - `globalFetch` → `{ok:false,status:400,data:<SecretRefError(name,'unavailable').message>}` (OQ-4);
  - `fetchNative` → throws that SecretRefError.
  - Any other answer is ordinary.

**R8 Refusals** (MC-14202, MC-14206, MC-14208)
- Every caller left on `resolveSecret` fails closed without being edited: the bare-fetch sites, DeepLX, and Vertex (vertexToken.ts:190 rejects, and `requestChatDataMain` answers fail with `noRetry`, 692-697).
- `inPageKey` goes at:
  - Horde, request.ts:1787 → bare fetch 1797;
  - Bedrock, anthropic.ts:459 `getCredentialParts`;
  - OpenRouter `risu/free`, openAI/requests.ts:239. Its list is the bare fetch at openrouter.ts:57, inside a catch that swallows every error (48-50, 141-142).

**R9 Copy** (MC-14207)
- Reword `secretRefUnsupported` (en.ts:922-923) platform-neutral via ui-copy; the translator role does the 7 other locales. No new key.

**R10 Docs and comments**
- server/node/readme.md:10.
- Wiki API-Keys-from-Environment-Variables.md: 5, 17-18, 21-28, 111-123, 197-203, 209-231, 240-247. Line 243 is stale: V2/V2.1 plugins never run (plugins.svelte.ts:360-371).
- Comments: secretRef.ts:9-20, 114-118, 240-245; secretKey.ts:8-13; secretFields.ts:7; wavespeedModels.ts:4-6; tts.ts:675.

**Out of scope**
- Runner placement (#2395).
- Proxying the bare-fetch sites (MC-14202).
- Scrubbing responses (MC-14203).
- Body substitution.
- Headers added through additional parameters on bare transports (these are not resolver paths).

## Caller enumeration (F1)
Built from the callers, opened in source. Search: grep `\b(resolveSecret|sendKeyLine|sendArgKey|leaseArgKey|sendPinnedOr|leaseRequestKey|resolveRequestKey|resolveImageKey)\b` over src, non-test. It is complete for these names.

Helpers:
- secretKey.ts `resolveRequestKey` (14-19) and `leaseRequestKey` (56-65) switch to `resolveSecretForProxy`. `leaseArgKey`, `sendKeyLine`, `sendArgKey` and `sendPinnedOr` (101-128) wrap them.
- A preview shows the key as typed.
- Resolving a token again returns it unchanged (request.ts:723 then `sendArgKey`).

| caller | resolver | downstream | class | r2 |
|---|---|---|---|---|
| anthropic.ts:91-93 | helpers | fetchNative 683-806, 977, 1044; globalFetch 540 | proxy | helper |
| anthropic.ts:459 Bedrock | key from 91 | SigV4 in the page | transform | inPageKey (S2) |
| google.ts:498-502 | helpers | query 512, 530, 533; fetchNative 627, 691, 1194 | proxy | helper |
| openAI/requests.ts:239 | leaseRequestKey | openrouter.ts:57 bare fetch (via 240) | bare | inPageKey (S2) |
| openAI/requests.ts:319, 587-591, 1004 | helpers | globalFetch 340, 763, 1009; fetchNative 674, 1192 | proxy | helper |
| openAI/responses.ts:241-244 | helpers | globalFetch 426; fetchNative 578, 659 | proxy | helper |
| request.ts:723, 778, 792, 1491/1498/1505 | helpers | builders above via `arg.key` | proxy | helper |
| request.ts:948, 1018, 1384, 1693 | helpers | globalFetch 953, 1083/1169, 1429, 1711 | proxy | helper |
| request.ts:1524 Ollama cloud | sendKeyLine | fetchNative via 201-218 (local Ollama has no key, 221-223) | proxy | helper |
| request.ts:1787 Horde | sendKeyLine | bare fetch 1797 `apikey` | bare | inPageKey (S2) |
| vertexToken.ts:190 | resolveSecret | RS256 mint in the page | transform | none |
| nanogpt.ts:66, 78, 130, 143, 172; openrouter.ts:39, 57 | resolveSecret | bare fetch | bare | none |
| tts.ts:232, 422, 661, 681 | resolveSecret | bare fetch 233, 428, 662, 679 | bare | none |
| tokenizer.ts:233; PlaygroundSubtitle.svelte:19 | resolveSecret | bare fetch 240 (local fallback 234-238); 16 | bare | none |
| translator.ts:261 DeepLX | resolveSecret | globalFetch plainFetchForce 271 | plain | none |
| stableDiff.ts:496 stability | resolveImageKey | bare fetch 517 | bare | passes resolveSecret (S3) |
| stableDiff.ts:414, 451, 653, 738, 794, 843 | resolveSecret / resolveImageKey | globalFetch | proxy | ForProxy (S3) |
| tts.ts:326, 391, 602; tokenizer.ts:277; translator.ts:213 | resolveSecret | globalFetch (283; 220) | proxy | ForProxy (S3) |
| modellist.ts:763 | resolveSecret | fetchNative 663 (query), 669, 678 | proxy | ForProxy (S3) |
| ollama.ts:30 | resolveSecret | globalFetch 33 (a localhost base is refused by R7) | proxy/plain | ForProxy (S3) |
| wavespeedModels.ts:15; contextualEmbedding.ts:41 | resolveSecret | globalFetch; 51, 82 | proxy | ForProxy (S3) |
| hypamemory.ts:125, 147 | resolveSecret | globalFetch 136, 149, no try; `!ok` throws (162-164) | proxy | ForProxy (S3) |
| hypamemoryv2.ts:465, 491; hypav2.ts:88; supaMemory.ts:247 | resolveSecret | globalFetch 480, 502; 96; 259 | proxy | ForProxy (S3) |
| index.svelte.ts:3778 | `resolve: resolveSecret` | emotion decision on globalFetch (catch-all, emotionDecision.ts:170-180) | proxy | ForProxy (S3) |

- The bare-fetch keyed set matches the reviewer's independent list.
- Under F2(a), the only possible error is to hand a non-proxy site a ForProxy resolver or a helper. Every such site is named here, and T23 tests them.

## Approach and stages (one PR, commits S1 to S3)
- **S1 server.**
  - envSecretRef.cjs plus the server.cjs wiring.
  - The route, the redirect header drop and the response-header strip.
  - The server tests.
- **S2 page core.**
  - secretRef.ts (R6), globalApi.svelte.ts (R7), the secretKey.ts helpers.
  - `inPageKey` at request.ts:1787, anthropic.ts:459 and openAI/requests.ts:239.
  - Test mocks: of the 38 test files that `vi.mock` secretRef, those whose module under test imports a new export must add it.
- **S3 proxied direct callers.**
  - The ForProxy switches.
  - `resolveImageKey` takes a resolver parameter; stability passes `resolveSecret`.
  - The MC-14207 reword with the locales, the docs and the comments.
- **Every intermediate commit fails closed.**
  - S1 alone: the old page path gets 404 and shows `unavailable`.
  - S1+S2: the direct callers answer `unsupported`.
  - No commit sends a literal or a token upstream (this replaces r1's "not bisect-safe").
- **Size:** production about 110, 170 and 40 lines; tests about 400, 500 and 200, plus the mock edits.

## Expected files
- **Production:**
  - server/node/envSecretRef.cjs (new), server/node/server.cjs.
  - src/ts/secretRef.ts, src/ts/globalApi.svelte.ts.
  - process/request/secretKey.ts, request.ts, anthropic.ts, openAI/requests.ts.
  - S3: model/modellist.ts, model/ollama.ts, process/wavespeedModels.ts, memory/contextualEmbedding.ts, hypamemory.ts, hypamemoryv2.ts, hypav2.ts, supaMemory.ts, process/stableDiff.ts, process/tts.ts, tokenizer.ts, translator/translator.ts, process/index.svelte.ts.
  - secretFields.ts (comment only).
- **Locales:** en plus 7 (translator).
- **Tests:**
  - new: storage/tests/envSecretRef.test.ts, nodeEnvSecretSubstitution.test.ts, globalApi.deferredSecret.svelte.test.ts, secretRefParity.test.ts, secretRefRefusals.test.ts;
  - rewritten: nodeEnvSecret.test.ts;
  - edited: nodeAuthFailClosed.test.ts:230-236, nodeBodyBeforeAuth.test.ts:262-273, secretRef.test.ts:97-216, vertexToken.test.ts, the mock factories;
  - rechecked: nodeAssetRoute.test.ts:339-346.
- **Docs:** server/node/readme.md, docs/wiki/API-Keys-from-Environment-Variables.md.

## Invariants and compatibility
- **I1 Parity.** What the server substitutes is a subset of what the tripwire refuses.
  - The grammar and the query-piece algorithm are shared.
  - The server substitutes only after the URL parses; the raw fallback covers unparseable URLs.
- **I2 The nonce stays in the page realm.**
  - `/proxy2`, the upstream, the fetch log, `getFetchLogs` (2481; v3.svelte.ts:1917) and the messages see `${NAME}`.
  - No plugin API exposes a resolver.
  - Plugins fetch only through `untrustedGlobalFetch` and `untrustedNativeFetch` (untrustedFetch.ts:41-52, 124-134), which sit behind the tripwire.
- **I3 Fail closed:** on the server (no I/O, no job), and by default on the page.
- **I4** Tauri and Android are byte-identical.
- **I5** The log stores `${NAME}`.
- **I6** An old bundle maps the 404 to `unavailable` (secretRef.ts:87-89).
- **Compatibility:**
  - `.bin`, `.rtb` and the database are untouched (MC-175, MC-223).
  - No storage change (MC-350).
  - The plugin contract is unchanged (wiki 247).

## Acceptance scenarios
- **A1** A Node chat with a header reference works, streamed or not. The upstream gets the value; the page and the log keep `${NAME}`.
- **A2** A Google query key is substituted and the other bytes stay as they are.
- **A3** `fetchNative` with a reference goes through `/proxy2` or the jobs.
- **A4** An unset or disallowed reference sends nothing upstream. The `unavailable` text names `${NAME}`. `globalFetch` returns a result; `fetchNative` throws.
- **A5** These answer `unsupported` with no request: the bare-fetch sites, DeepLX, Vertex, Bedrock, Horde, `risu/free`, and the localhost and userscript routes.
- **A6** A plugin or preset literal is refused with `inRequest`. A forged token is sent verbatim.
- **A7** The route never returns a value; an old bundle shows `unavailable`.
- **A8** Tauri and Android are unchanged.
- **A9** A cross-origin redirect carries no substituted header.

## Required tests
- **Pre-fix base:** c1ae63c43. Every reproducer is DESIGNED, NOT DEMONSTRATED until its pre-fix run is recorded.
- **Fixtures (MC-329):**
  - a real child server (`startNodeServer`, nodeServerFixture.ts:182, `output()`);
  - loopback targets as in nodeProxyHeaders.test.ts;
  - the real `globalFetch` and `fetchNative`, with the platform mocked as in globalApi.secretRef.svelte.test.ts:31 and global `fetch` as the wire;
  - consumers called through their exported entries.

| id | scenario | class | pre-fix: expected failure | fixture |
|---|---|---|---|---|
| T1 | A7 route: set, unset, `PATH`, `AWS_SECRET_ACCESS_KEY`, malformed, non-string and missing all get the identical 404 with no-store; unauthorized is refused | reproducer | set key → 200 `{value}` (1655) | child; also nodeAuthFailClosed, nodeBodyBeforeAuth |
| T2 | `/proxy2` risu-header `authorization: Bearer ${RISU_TEST_KEY}`, `x-api-key: ${RISU_TEST_TOKEN}` → the target gets the trimmed values | reproducer | the literal | child + loopback |
| T3 | Query `?q=a+b%20c&key=${RISU_AMP_KEY}&x=%7E` with the value `a&b c+d/é`, also in `%24%7B..%7D` form → decodes to the value; the other pieces are byte-identical | reproducer | the literal | same |
| T4 | GET `/proxy2` substitutes; `/proxy` GET without risu-header substitutes a raw-client `x-api-key` | reproducer | the literal | same |
| T5 | Jobs substitute headers and the normalised URL. Unset → a synchronous coded 400, no jobId, 0 hits | reproducer | job created, literal sent | same |
| T6 | Unset `RISU_MISSING_KEY` → 400 with the code and the header; 0 hits | reproducer | literal sent | same |
| T7 | `${PATH}`, set-but-unlisted `${OPENAI_API_KEY}`, an empty value, a multiline value and `\u0001` → identical refusals; `RISU_ALLOWED_ENV` admits the unlisted one | reproducer | forwarded | same |
| T8 | Non-grammar `${risu_x}`, `${RISU-X}`, `${ RISU_X }`, `${${RISU_X}}`, `Basic ${RISU_X}`, `${RISU_X}x` in a header and in the query → the exact literal | compatibility guard (passes before and after) | none | same |
| T9 | A answers 307 to cross-origin B. B gets neither the substituted `authorization` nor `x-custom-key`, and B's URL is the Location. A same-origin 307 keeps Authorization. A literal Location reference reaches B as a literal | reproducer for the `x-custom-key` leg; other legs are guards | B gets `x-custom-key` | two loopback targets |
| T10 | Non-disclosure across the route, success, unset, policy (`http://10.0.0.1/`), invalid header, timeout, closed port, job refusal, job WS error and `validateHeaderValue` refusal: no value (raw, JSON-escaped or percent-encoded) in status, headers, body or `output()` | route leg is a reproducer; the rest are guards | route returns 200 `{value}` | child |
| T11 | An upstream `risu-secret-ref-error` is not relayed | reproducer | relayed (1116-1130) | loopback |
| T12 | Unit envSecretRef.cjs: grammar, atomicity, piece rewrite, header-value refusal, injected env | guard | none | node |
| T13 | Parity corpus (scheme case, tab, trims, `+`, `%2B`, `%24%7B`, double encoding, joined duplicates) through server detection and `assertNoSecretRef`. Plus URLs `new URL` rejects (`http://exa mple.com/?key=${RISU_X}`, `http://[::1/?key=${RISU_X}`, `/v1?key=${RISU_X}`, `ht!tp://h/?key=${RISU_X}`): the server substitutes nothing and the child answers the gate's 400 with 0 hits; the tripwire throws `inRequest` | invalid-URL tripwire leg is a reproducer; the rest are guards | the tripwire returns silently (256-259) | createRequire of the .cjs; child |
| T14 | Node `resolveSecretForProxy` → token, not `isSecretRef`, no fetch; `deferredSecretName` → name | guard (new export) | none | secretRef.test.ts |
| T14b | F2(a): Node `resolveSecret('${RISU_X_KEY}')` throws `unsupported`; the wire mock is not called | reproducer | POSTs `/api/env-secret` and returns the value | same; the mock answers 200 `{value}` |
| T15 | `requestWavespeedModels('${RISU_X_KEY}')` on Node → one fetch, to `/proxy2`, with risu-header `Bearer ${RISU_X_KEY}` | reproducer | first fetch is `/api/env-secret` | globalApi.deferredSecret |
| T15b | Helper path: `requestOpenAI` non-stream with `openAIKey = ${RISU_X_KEY}` → `/proxy2` with `Bearer ${RISU_X_KEY}` | reproducer | same | same |
| T16 | `globalFetch` and `fetchNative` with Google-shaped URLs (raw `?key=<token>` and `searchParams.set`) → risu-url carries `key=${RISU_X_KEY}`; the other bytes are unchanged | reproducer | same | same |
| T17 | A Node `fetchNative` POST with a token: a non-local route → `/proxy2`, never a bare fetch; the local-network stream route → job headers restored; a job SecretRefError does not fall back to `/proxy2` | reproducer | bare fetch with the value | same |
| T18 | Coded 400 from `/proxy2`: (a) `globalFetch` resolves `{ok:false,status:400,data}` with the `unavailable` text naming `${RISU_MISSING_KEY}`, and does not reject; (b) `fetchNative` rejects `SecretRefError` `unavailable`; (c) hypamemory `openai3small` (no try) rejects with its `!ok` string (162-164) holding that text, after `/proxy2` got `Bearer ${RISU_MISSING_KEY}`; (d) a coded answer naming a reference the request did not carry is an ordinary result | reproducer | the resolve fails at `/api/env-secret`; `/proxy2` is never called | same |
| T19 | A token in the body, the path or a non-whole header, or on `plainFetchForce`, localhost or userscript → `unsupported`, no call | route legs are reproducers; the rest are guards | value sent | same |
| T20 | The same `arg` twice → `/proxy2` twice with `${NAME}`; `arg.headers` still holds the token | guard | none | same |
| T21 | `untrustedGlobalFetch` and `untrustedNativeFetch` with a `Bearer ${RISU_X_KEY}` header, a query reference or an additional-param `header::X` reference → `inRequest`. A zero-nonce token reaches `/proxy2` verbatim | guard | none | untrustedFetch.ts:41, 124 |
| T22 | After T15-T17: the log, `getFetchLogs()` and the messages hold `${RISU_X_KEY}`, never the token or the nonce | guard | none | same |
| T23 | A5 table on Node → `unsupported` through each site's existing path, and no fetch: nanogpt ×5, openrouter ×2, tts 233/428/662/679, stability 517, tokenizer 240 (local fallback), PlaygroundSubtitle, DeepLX, Horde (no stablehorde.net call), `risu/free` (fail, `noRetry`) | reproducer | `/api/env-secret`, then a bare fetch with the value | secretRefRefusals.test.ts |
| T24 | `vertexAccessToken(db,'${RISU_V_KEY}',t)` on Node rejects `unsupported`; neither `mintToken` nor fetch is called | reproducer | resolves through the route | vertexToken.test.ts |
| T25 | Bedrock on Node with a reference → fail with the `unsupported` text and `noRetry`; no signing, no fetch | reproducer | `/api/env-secret`, then `bedrockKeyInvalid` or a send | anthropic request test |
| T26 | Tauri: both resolvers invoke `read_env_secret` and return the value; no token; Horde, Bedrock and Vertex use the value | guard | none | secretRef.test.ts:90 plus new |
| T27 | Plain web: both resolvers throw `unsupported` | guard | none | secretRef.test.ts |
| T28 | S3 callers on Node each reach `/proxy2` with `${NAME}`: hypamemory, supaMemory, contextualEmbedding, DeepL, tts openai, dalle, modellist, tokenizer 277, emotion | reproducer | first fetch is `/api/env-secret` | globalApi.deferredSecret |

## Mutants to kill (scratch load-hook only)
| mutant | broken rule | test that must fail |
|---|---|---|
| M1 | Headers only, no query substitution | T3, T16 |
| M2 | An unset name forwards the literal | T6 |
| M3 | `isResolvableEnvName` skipped | T7 |
| M4 | The route returns the value | T1, T10 |
| M5 | `Basic` accepted, or names matched case-insensitively | T13, T8 |
| M6 | Dropped (F4) | — |
| M7 | Value inserted unencoded | T3 |
| M8 | Job substitution happens after create | T5 |
| M9 | The refusal echoes the value | T10 |
| M10 | ForProxy returns the literal `${NAME}` | T15, T15b |
| M11 | Tripwire relaxed | T21 |
| M12 | Restore ignores the nonce | T21 |
| M13 | Restore mutates `arg` | T20 |
| M14 | `registerSensitive(token)` dropped | T22 |
| M15 | `fetchNative` not forced through the proxy | T17 |
| M16 | Plain-fetch route accepts a token | T19 |
| M17 | A body token is accepted | T19 |
| M18 | Node `resolveSecret` returns a token | T14b, T23 |
| M19 | Horde `inPageKey` dropped | T23 |
| M20 | Tauri returns a token | T26 |
| M21 | Coded answer not mapped | T18 a/b |
| M22 | Upstream code header relayed | T11 |
| M23 | `x-custom-key` kept on a cross-origin hop | T9 |
| M24 | Location substituted | T9 |
| M25 | `globalFetch` rethrows | T18 a/c |
| M26 | Server substitutes when the URL does not parse | T13 server leg |
| M27 | Tripwire raw fallback removed | T13 tripwire leg |
| M28 | Bedrock `inPageKey` dropped | T25 |
| M29 | Helpers back on `resolveSecret` | T15b |
| M30 | `risu/free` `inPageKey` dropped | T23 |
| M31 | Coded answer mapped without the name check | T18 d |
| M32 | One S3 switch reverted | T28 row |

## Critical contracts (opus-reviewer)
| contract | failure it guards against |
|---|---|
| CC1 Tripwire, marker and default | A preset or plugin literal gets substituted toward attacker.example, or a missed site leaks the nonce. |
| CC2 Server parity and fail-closed | A broader grammar, a parser divergence or an unresolvable name reaches upstream. |
| CC3 Route retirement | The route still returns values. |
| CC4 Redirect header drop | An upstream-chosen origin receives a substituted header. |
| CC5 Non-disclosure | An error path or a log line echoes the value. |

## Risks and trade-offs
- **MC-14201 residual (accepted).** A hostile enrolled script that redirects a provider URL gets substitution toward its own host. A success-based probe of names is inherent.
- **Private LAN providers** with references on `/proxy2` get `PROXY_DESTINATION_BLOCKED`, unless `RISU_PROXY_ALLOW_PRIVATE=1` is set or the local-network route is used.
- **`risu/free`** with a reference on Node now answers `unsupported`, because its list is a MC-14202 site. A silent empty list would be worse.
- **Mock churn.** A missing export fails loudly, not silently.
- **R4 restriction.**
  - Scope: the Node proxy, referenced keys only.
  - Authority: the orchestrator's OQ-5 decision.
  - Asset: the env key. It affects no known provider. MC-8040 was weighed: the scope is narrow.
- **R6 tripwire fallback.** This is a design choice. It changes only URLs that cannot be sent anyway.

## Finding dispositions (Gate 1 round 1)
- **F1 ADDRESSED.**
  - Horde is now in R8 (`inPageKey`), with a T23 row and M19.
  - The caller-based enumeration table, opened from source, replaces the file grep. It also surfaced `risu/free` (requests.ts:239: T23, M30).
- **F2 ADDRESSED, option (a).**
  - Covered by R6, T14b and M18.
  - S3 is now the ForProxy switches only; the bare-fetch sites are not edited.
- **F3 ADDRESSED.**
  - `globalFetch` returns a result and `fetchNative` throws (R7). T18 (a–d) covers both, including the hypamemory no-try row.
  - Retry choice: the streaming/`fetchNative` paths keep `noRetry` (692-697). The non-streaming `globalFetch` choice is stated as OQ-8.
- **F4 ADDRESSED.** The query refusal, the T9 502 leg and M6 are gone. The header drop stays (M23), and the Location rule is now covered by M24.
- **F5 ADDRESSED.**
  - OQ-6 A is kept, with T8 as a compatibility guard.
  - The substitution order is stated in R2.
  - T13 now includes rejected URLs, with the raw fallback (M26, M27).
- **F6 ADDRESSED.**
  - The `gateProxyUrl` order and the policy independence are stated.
  - The `/proxy` GET raw-header source is stated in R2 and tested in T4.
  - The job fallback stays refused (T17).

## Premises
- **REOPENED**
  - server.cjs: 826-834, 922, 938-1172, 1402-1509, 1572-1656, 3267-3278.
  - proxyPolicy.cjs: 265-315.
  - secretRef.ts: 70-156, 225-268. secretRefPattern.ts: 6. secretKey.ts: the whole file.
  - request.ts: 195-223, 490-555, 669-803, 1505-1572, 1778-1797.
  - anthropic.ts: 440-464. google.ts: 445-539. vertexToken.ts: 170-198.
  - openAI/requests.ts: 232-241, 760-790. openrouter.ts: 35-65, 141-142. hypamemory.ts: 118-164.
  - The caller grep.
  - globalApi routing and the plugin surface (r1). en.ts: 918-927.
- **INHERITED FROM SIZING**
  - Downstream line numbers for stableDiff, tts, tokenizer, translator, hypamemoryv2, hypav2, supaMemory, contextualEmbedding, modellist and wavespeed. These are grep hits checked in r1 and not re-read this round.
  - nodeRoutesUnchanged.test.ts is unaffected.
- **CLAIM for the implementer.** A status-400 builder failure is not `failByServerError`, so neither scheduledRun.ts:492 nor the retry sleep (request.ts:540-545) treats it as transient. Check this before closing OQ-8.

## Open items
- **OQ-8 (error behaviour; the orchestrator may settle it; it does not block S1 or S2).** A non-streaming chat through `globalFetch` gets the coded result as an ordinary 400, so `requestChatData` (527-553) retries it up to `requestRetrys` times before moving to the next fallback model.
  - **(A, recommended) Accept the bounded retries.**
    - Each retry is answered locally, with no upstream I/O.
    - The final failure names `${NAME}`.
    - The fallback order then matches what `noRetry` gives.
    - No code is needed.
  - **(B) Carry `noRetry`.** Either `requestChatDataMain` matches the attempt's failure text against messages that `globalFetch` recorded (module-local, not concurrency-safe), or about 10 non-streaming builders map status 400 together with the code. That is more code at the security edge for a latency-only gain.
  - Record it as `Kind: product ruling` if it is escalated.
- No other questions are open. OQ-1, 2, 3 and 7 became MC-14205..14208; OQ-4, 5 and 6 were settled by the orchestrator.
- Artifacts: this file. r1's PLAN.md is unchanged.
