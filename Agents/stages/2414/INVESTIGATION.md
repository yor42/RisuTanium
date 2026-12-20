STATUS: SIZED (read-only; no tests run; worktree C:\Projects\RisuAI\.claude\worktrees\envsecret, origin/main c1ae63c43)

# #2414 sizing: /api/env-secret stops returning values

## Summary
- The route is called from one place only (readEnv in secretRef.ts:70-94). Substitution on the server is feasible for the ~20 request-builder paths that go through globalFetch/fetchNative -> /proxy2 (headers + URL). It does NOT cover ~12 call sites that use a bare browser `fetch(...)` with the resolved key, and it cannot cover Vertex (client-side RS256 JWT mint).
- Premise to correct: "substitution in the outgoing proxied request" is not one change. The key is moved by the client through a page-side seam (resolveSecret) at ~63 call sites in 27 files; a server-substituting design must make the page send a placeholder, which the page's own tripwire (assertNoSecretRef) currently forbids.
- Security premise: server substitution into an arbitrary destination lets any enrolled page (plugin, card script, XSS) send `Authorization: Bearer ${RISU_X_KEY}` to an attacker host through /proxy2 and have the server exfiltrate the value to it. Unless substitution is bound to a destination, the page-never-sees-the-value property is cosmetic. Product question Q1.

## Findings (all VERIFIED by opening source unless marked INFERRED)

### 1. Consumers on the Node-server path
Resolver: secretRef.ts:119 resolveSecret -> fetchSecret -> readEnv; Node branch POSTs /api/env-secret (79-86) with risu-auth, takes `data.value`. Cache 5 min in page memory (25, 124-127); `registerSensitive` feeds log redaction (136).

Classification:
(a) already proxied, substitution possible (key sits in a header or URL query, transport is globalFetch/fetchNative -> fetchWithProxy / fetchNative throughProxy -> /proxy2 with risu-header JSON + risu-url header; globalApi.svelte.ts:2094-2110, 3481-3520):
- Chat requests via secretKey.ts seam (leaseRequestKey/sendKeyLine/sendArgKey/sendPinnedOr/resolveRequestKey, secretKey.ts:14-127): anthropic.ts:91-93; openAI/requests.ts:239,319,587-591,1004; openAI/responses.ts:241-244; request.ts:723,778,792,948 (novelai), 1018 (mancer header), 1384 (novellist Bearer), 1491-1524 (ollama), 1693 (cohere), 1787 (horde); google.ts:497-533. Keys are in headers except Google (below).
- Google: key placed in URL query `?key=${apiKey}` (google.ts:512,530,533). Substitution must cover the risu-url header, not only risu-header.
- Image/TTS via globalFetch: stableDiff.ts:26-28 resolveImageKey, 414-417 (NAI), 455, 563, 684, 744, 801, 887-965 (all globalFetch; key in header); tts.ts:326/336 (oai), 391, 602 (fish, globalFetch).
- Embeddings/memory via globalFetch: hypamemory.ts:125-149, hypamemoryv2.ts:465-502, hypav2.ts:88-96, supaMemory.ts:247-259, contextualEmbedding.ts:41-82 (voyage), wavespeedModels.ts:12-15, translator.ts:213-226 (DeepL header), ollama.ts:30-33 (model list), tokenizer.ts:277-286 (geminiTokenizer, header `authorization`), modellist.ts:663-678 (fetchNative; google puts key in URL, line 663), emotionDecision via index.svelte.ts:3778 (INFERRED same seam; not opened).
- Streaming: globalApi.svelte.ts fetchNative -> /proxy2 (3504) or, only for node + openai_streaming + local-network route, /proxy-stream-jobs (3482-3496; body base64, headers map; PROXY_JOB_POLICY allowPublic:false server.cjs:888). Key is in headers.

(b) direct browser fetch with the resolved key, would BREAK (value must be in page, or the call must first be moved to the proxy):
- nanogpt.ts:64-66, 77-78, 129-130, 142-143, 172-175 (5 sites, x-api-key / Bearer)
- openrouter.ts:39-43, 57-61 (2)
- tts.ts:232-233 (elevenlabs speech), 422-428 (HF), 661-662 (elevenlabs voices), 679-681 (fish voices) (4)
- stableDiff.ts:517-524 (stability, formData)
- tokenizer.ts:233-240 (google countTokens, key in URL, bare fetch)
- PlaygroundSubtitle.svelte:16-19 (openai whisper)
- translator.ts:271 DeepLX: globalFetch with plainFetchForce:true; decidePlainFetch (androidHttp.ts:23-30) -> fetchWithPlainFetch, a bare browser fetch -> (b) unless plainFetchForce is dropped for refs.
Count: 15 call sites in 7 files (VERIFIED by grep of `fetch(` beside resolveSecret; not every other bare fetch in those files was opened).

(c) value needed client-side:
- vertexToken.ts:189-190: `mintToken(email, await resolveSecret(privateKey))` signs an RS256 JWT in the page (112 registerSensitive(jwt)), minted token then goes in headers and is cached (memoryToken, 193). A placeholder substitution cannot produce a JWT. Needs a server-side mint endpoint (new contract) or Vertex-by-reference is dropped for Node. Also fetchSecret rejects multi-line values (secretRef.ts:108) and the route does too (server.cjs:1651), so a PEM must be single-line already; behavior of mintToken on literal `\n` not read (UNCERTAIN, not decision-critical for sizing).
- Key rotation/keyRing: NOT (c). Line selection (pickLine, secretKey.ts:64) happens before resolve and works on the reference text; a placeholder per line rotates the same. Limit-status handling (limitedField, 134-140) uses field names only. Rotation of a multi-line key field whose lines are `${NAME}` is unaffected.
- Body: no consumer found that puts a resolved key in a JSON body (INFERRED from the sites above: headers, URL query, formData header). The /proxy POST body is re-serialised JSON.stringify(req.body) (server.cjs:1488), so body substitution is neither needed nor easy; leave it out.

### 2. Tauri
read_env_secret exists (src-tauri/src/lib.rs:85, registered 1028); secretRef.ts:71-73 takes it first. Untouched by a Node-only change, provided readEnv keeps the Tauri branch. Tauri has no server proxy, so (b)/(c) sites keep working there unchanged.

### 3. Server proxy points for substitution
- /proxy, /proxy2 GET+POST (server.cjs:1565-1570) -> readProxyRequest (1431-1473): URL from risu-url header (decodeURIComponent) or ?url=; headers from risu-header JSON -> sanitizeOutboundHeaders (proxyPolicy.cjs:265-315). Natural substitution points: on the `header` map after sanitize (header values) and on `urlParam` before requestChecked (URL query). Redirects: requestChecked drops CROSS_ORIGIN_CREDENTIAL_HEADERS on cross-origin hop (server.cjs:1070-1074) - a substituted Authorization is dropped on such hops, but a query-string key is not (gateProxyUrl re-evaluates only the Location).
- /proxy-stream-jobs (1572-1637): headers via sanitizeOutboundHeaders(req.body.headers); url gated local-network only.
- Not covered by a simple point: WebSocket, hub-proxy (hub origin, not a key path).
- Log/redaction: page fetch log is built from the page's own headers/URL (addFetchLog at 3154; addFetchLogInGlobalFetch 1908). With placeholder sent, the log naturally shows `${NAME}`; redactResolved (secretRef.ts:179) becomes a no-op for substituted values (nothing registered) but still needed for the Vertex token and Tauri. No server request log of header values found in the proxy path (not exhaustively checked). Responses: an upstream that echoes the key in an error body would now reach the page raw (previously redactResolved scrubbed the log copy only, not the response); optional server-side response scrub, decision Q3.
- Tripwire: assertNoSecretRef (secretRef.ts:246; called globalApi.svelte.ts:1826 globalFetch, 3100 fetchNative, schedulePrepare.ts:375) throws on any header/query value that is a whole reference, by design so plugins cannot make the app send a server secret. A placeholder-sending internal caller hits the same throw. A new, non-plugin-forgeable marker is required (e.g. internal-only argument or a distinct token form the plugin-reachable wrappers cannot pass). Which fetch functions are plugin-reachable was not enumerated here (INFERRED from the doc comment at secretRef.ts:240-244). This tripwire design is the highest-risk item of the ticket.

### 4. Failure behaviour
- Old cached page bundle calling a stopped route: readEnv (secretRef.ts:87-89) throws SecretRefError(name,'unavailable') on any non-ok; if the route returned 200 without `value`, fetchSecret (107-111) also maps undefined to '' -> same 'unavailable'. Message (en.ts:918-919) says not set / server disallows / refused; it does not say "reload". An old bundle with a 404/410 therefore reads as "unset variable"; request is not sent. No crash. If the new server substitutes only when the page sends a placeholder, an old bundle never sends one (it resolves first), so old bundles fail closed at resolve.
- Unset/disallowed name: today 404 {error:'unavailable'} identical for both (server.cjs:1646-1654), tested. Server substitution must keep the same indistinguishability, and must fail the proxied request (not send the literal `${NAME}` upstream) with an error the page maps to SecretRefError. Today's per-name list is isResolvableEnvName (826-834: RISU_*_KEY/_TOKEN or RISU_ALLOWED_ENV) - reusable for substitution gating; keep it.

### 5. Tests
- src/ts/storage/tests/nodeEnvSecret.test.ts: whole file pins value-returning behavior (lines 56-100 assert `{value}`; 49-54, 70-79, 89-107 refusal cases survive if route kept as 404). Rewrite.
- nodeAuthFailClosed.test.ts: 142-147 (blank credential, passes if any 4xx), 202-217 guards, 230-236 asserts 200 and `reply.body` contains ENV_VALUE -> must change; 242-247 digest-bearer 4xx still passes.
- nodeBodyBeforeAuth.test.ts: 140 (S3-T1f body-before-auth), 262-265 S3-G6 asserts token answers 200 -> change.
- nodeAssetRoute.test.ts:339 route-table check of /api/env-secret (inspect the expectation).
- src/ts/secretRef.test.ts:97-105+ ("Node server is asked over POST /api/env-secret"), 111-216, and globalApi.secretRef.svelte.test.ts:213-245; plus per-provider tests mocking resolveSecret (keyRotation.test.ts, secretRefText/Media/Memory/Providers.test.ts, vertexToken.test.ts, many `vi.mock('src/ts/secretRef', ...)` files, ~20) - mocks stay valid if the resolveSecret signature is kept.
- nodeRoutesUnchanged.test.ts exists (not opened; matches no `env-secret` string) - likely unaffected; confirm.
- Also server/node/readme.md:10 documents the route; must change.

## Smallest coherent shared-cause correction (judgement; one design option, not a decision)
Shared cause: the page is the secret resolver. Smallest change that meets MC-14200 on Node:
1. Server: stop returning `value`; route answers 404 uniformly (or 410) for everything; add a substitution step in readProxyRequest/proxy-stream-jobs for header values and URL query values, gated by isResolvableEnvName, failing closed with a coded error when unset.
2. Client: on Node, resolveSecret(ref) returns the reference unchanged ("deferred") for sites that go through the proxy; a marker so the tripwire lets those through; keep redaction label as the ref.
3. Per (b) site: either route through globalFetch/proxy (change transport; CORS/behavior risk) or accept "reference unsupported on Node here" via SecretRefError('unsupported') and a UI note.
4. Vertex: decide (c).
Stages: S1 server substitution + route retire + server tests (prod ~60-90, test ~150-250). S2 client deferred-resolve + tripwire marker + seam tests (prod ~60-120, test ~150-250). S3 move/refuse the 15 (b) sites (prod ~80-200, tests ~100-200). S4 Vertex (prod ~80-150 if a server mint endpoint, much less if refused; tests ~80-150). Whole: roughly 300-560 prod, 500-850 test; Tier 2 (critical contracts: security enforcement, tripwire) -> opus-reviewer for review. S1 alone is NOT shippable: it breaks every Node-page ref until S2/S3.

## BLAST RADIUS
- Resolver call sites: 63 occurrences in 27 non-test files (grep count `resolveSecret|resolveKey\w*\(|secretRef['"]`; includes imports), 21 files with a real resolveSecret call. Seam helpers: ~35 call sites in request/*.
- (b) sites: 15 in 7 files; (c): 1 (vertexToken.ts).
- Tests touching the route: 5 files; resolver-mock tests ~20.
- Tauri and Android unaffected if readEnv branch order is kept.

## LOAD-BEARING RISKS
1. Exfiltration via substitution to any host (see Q1); today equivalent exposure but the ticket's purpose is lost.
2. Tripwire bypass design: any marker reachable by plugins reopens "plugin makes the app send a server-held secret".
3. Redirect: URL-query keys (Google) survive a cross-origin redirect hop; header keys are dropped (server.cjs:1070).
4. Fail-open: an unset name must not forward the literal `${NAME}` upstream.
5. Response echo of the key to the page (Q3).
6. The page-side cache/inFlight/registerSensitive are bypassed for substituted refs; tests asserting cache TTL (secretRef.test.ts:160-216) become Node-irrelevant but remain for Tauri.

## UNCERTAIN
- emotionDecision (index.svelte.ts:3778) and every bare `fetch(` in the 7 (b) files beyond those listed; a full enumeration needs a second pass (query: `fetch(` within 5 lines after resolveSecret, all src/ts).
- Whether plugin-reachable fetch wrappers are only globalFetch/fetchNative (needs grep of plugin API definitions).
- Vertex mintToken PEM handling of single-line env values.

## Decision-critical questions for the maintainer
Q1. Bind substitution to a destination? (e.g. only substitute when the request host matches the provider the ref was entered for, or a per-name allowlist like RISU_ALLOWED_ENV hosts) vs. any host (private-only barebones per MC-874, then the "page never sees it" is only against passive response/JS read, not against a hostile card/plugin).
Q2. For the 15 bare-fetch (b) sites and Vertex: move to proxy / refuse `${NAME}` on Node with a message / keep a value-returning path for them only (contradicts MC-14200)?
Q3. Scrub the key from upstream responses on the server?
Q4. Old-bundle message: is the generic "unavailable" text acceptable, or a "reload the page" hint (new en + 7 locales)?

Scratch artifacts: none besides this file.
