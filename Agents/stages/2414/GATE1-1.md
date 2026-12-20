[REJECT]

# Gate 1 round 1, #2414 plan (Node env-secret to server-side substitution)

Reviewer: adversarial-reviewer. Worktree C:\Projects\RisuAI\.claude\worktrees\envsecret, plan Agents/stages/2414/PLAN.md, rulings MC-14200..14208 (not relitigated). Read-only review, no commands beyond reads and greps; no scratch files besides this report. Line numbers are at the worktree snapshot.

## Summary
The core design is sound: the unforgeable per-page nonce token, the tripwire kept as the only gate, the server grammar a subset of the tripwire grammar, fail-closed 400, and the uniform 404. One consumer is missing from the refusal list (Stable Horde), and the survey method that produced the list is the reason. OQ-4 as recommended breaks a non-throwing contract. R4's query-refusal half does nothing. Fix these and the plan is acceptable.

## Findings

### F1 SUBSTANTIVE (verification-gap; follow-up class fix-in-this-PR) Missing bare-fetch consumer: Stable Horde text generation
- Contract: R9/A5 and MC-14202, "every call site of resolveSecret on the Node path is proxied-with-substitution or refuses unsupported".
- Evidence: src/ts/process/request/request.ts:1786-1797. `sendKeyLine(arg,'hordeConfig.apiKey')` goes through leaseRequestKey to resolveSecret (secretKey.ts:56-64, 108-110). The value is placed in an `apikey` header and sent by a bare `fetch("https://stablehorde.net/api/v2/generate/text/async")`. Lines 1820-1822 are further bare fetches. The plan's "bare-fetch list COMPLETE" came from grepping 16 resolver files only (PLAN "Premises"). request.ts, which holds the sendKeyLine consumers, was not in that grep.
- Input and state: Node page, `hordeConfig.apiKey = ${RISU_HORDE_KEY}`. Under R6 resolveSecret returns a token and the site does not refuse. The token `risu-deferred-<nonce>-NAME` goes to stablehorde.net as the apikey. Outcome: a wrong-key failure with no `unsupported` message, and the page-load nonce is disclosed to a third party. No secret value leaks. The nonce is the only thing that makes the marker unforgeable, so a design that lets it reach third parties is worse than one that fails closed.
- Closure condition: add Horde (request.ts 1787-1797) to R9 and T23. Replace the file-list grep with a caller-based enumeration. List every caller of resolveSecret, sendKeyLine, sendArgKey, leaseRequestKey and resolveRequestKey. Classify each downstream use as globalFetch, fetchNative, a bare fetch or a transform, and attach the table to the plan. My own enumeration of bare `fetch(` under src/ts that carries a resolved key: nanogpt x5, openrouter x2, stableDiff:517, tts:233, 428, 662, 679, tokenizer:240, PlaygroundSubtitle:16, request.ts Horde 1797/1820/1822. Everything else I found goes through globalFetch or fetchNative: hypamemory, hypamemoryv2, hypav2, supaMemory, contextualEmbedding, emotionDecision, tokenizer:283, translator, stableDiff NAI/fal/imagen/compat/wavespeed. The other speech, chroMemory and MCP paths use currentServiceKey (no resolution). The utility/speech/transport.ts:61 fetch is keyed but takes its key from the clip connection, not resolveSecret; I verified only that no resolveSecret/sendKeyLine appears under utility/ (my grep covered process/utility only, non-test). COMPLETE for the greps named, not proof of absence everywhere.

### F2 SUBSTANTIVE (new-risk by design, defect-class; fix-in-this-PR) Default-open token: every missed site silently sends the token
- Contract: R6. resolveSecret returns the token everywhere on Node by default; each of ~16 bare-fetch sites must be switched by hand. F1 shows the hand list was already wrong once.
- Closure condition (either one). (a) Invert the default: on Node, `resolveSecret` throws `unsupported` and a new `resolveSecretForProxy` (used only by the helpers on globalFetch/fetchNative paths) returns the token. Then a missed site fails closed. Or (b) keep the default and add a table-driven guard that fails when any non-test module imports resolveSecret/secretKey helpers and also contains a bare `fetch(` on the key path. Option (a) removes the failure class and is my recommendation. Note secretKey.ts and secretRef.ts are the only two choke points, so (a) is small.

### F3 SUBSTANTIVE (defect; fix-in-this-PR) OQ-4 verdict: do NOT make globalFetch throw
- globalFetch never throws: lines 1892-1894 convert every error to `{ok:false,status:400,data}` and the inRequest tripwire is a result (it is thrown inside that try). Callers wrap only the resolve in try (plan notes translator.ts:212-226 itself), so a throw escapes translate(), hypamemory (136, no try around the call), supaMemory, tts and others.
- Required: globalFetch returns `{ok:false,status:400,data:<SecretRefError message>}` for the coded 400. fetchNative already throws (Response API), so mapping to a thrown SecretRefError there is right. For chat retries, carry the no-retry decision on the existing fail result the way other config errors do (e.g. noRetry set by the caller from the matching message or kind), and state the choice. T18 must assert a result, not a rejection, for globalFetch, plus one table row for a consumer without a try (hypamemory).

### F4 EDITORIAL (known-limitation, or drop) OQ-5 verdict: keep the header drop, drop the query refusal
- A redirect hop sends a new URL from Location; the substituted query is not carried across hops by Node/undici. Only headers carry. So "refuse a cross-origin hop if the URL carried a substituted query" refuses a hop that never carried the value. The only way the value reaches a hop is Location echo by the upstream (MC-14203 accepted, no scrub).
- Adopt the plan's own least-restrictive alternative minus the Location check: header-drop on cross-origin (all substituted header names plus CROSS_ORIGIN_CREDENTIAL_HEADERS), Location never substituted, no new 502. Fewer branches in a security-critical redirect function and nothing is lost. Drop T9's 502 leg and M6 accordingly.

### F5 EDITORIAL OQ-6 verdict: A (forward unchanged) is sound
- It matches the documented plugin contract (wiki line 247) and today's behaviour, and the tripwire refuses nothing outside the grammar either. Option B would change behaviour for any non-page `/proxy` client. Keep T8 as a compatibility guard. T13 corpus must also include URLs that `new URL` rejects: the tripwire returns silently on those (secretRef.ts:256-259), so the server must either also refuse to substitute in them or reject the URL before substitution. State the order (substitute only after the URL parses) and test it. For the stream-job route, the gate at server.cjs:1580 normalises the URL first; substitute on the normalised string.

### F6 EDITORIAL Open interfaces to settle in the plan
- Order of substitution against `gateProxyUrl` on /proxy2 is not stated (jobs: gate first, server.cjs:1580-1610). Host policy cannot be affected by a query-only substitution, but state it.
- `/proxy` GET with no risu-header uses the browser's own headers as the source (readProxyRequest:1449-1458). Substitution there is reachable by an authenticated client with raw headers; that is within MC-14201 but say so in R2.
- OQ-1 needs the fallback from the job WS path at globalApi:3499-3501 to stay refused for SecretRefError; the plan already says so (R7). Keep T17 covering it.

## Answers to the brief's falsification points
1. Value reaching page/response/log/error/redirect: no path found in the plan beyond MC-14203 upstream echo (accepted). Fail-open `${NAME}` upstream: R3 refuses every unresolvable in-grammar ref before any I/O; non-grammar `${...}` is forwarded literally by design (OQ-6 A), which is a literal, not a secret. Stream jobs and redirects covered by R3/R4. No error handler echoes a value: server.cjs:3270 logs only name/message of the error; I found no server-side console call that prints a URL or header (grep for console.* with url/header returned nothing). Residual: validateHeaderValue failures must not put the value in the message; R3 says the answer is uniform, add a test that asserts the log line too (T10 does cover fixture.output()).
2. Forgery: header values from sanitizeOutboundHeaders (proxyPolicy.cjs:265-315) reject arrays and objects, so the tripwire's string-only filter (secretRef.ts:229-232) cannot be dodged by a non-string. Duplicate-case names join with ", " after the tripwire has seen each component, so the server set is a subset. The nonce stays in a closure; the plugin surfaces are the untrusted wrappers behind the tripwire. The leak risk is the nonce, not the key: F1/F2 are the only concrete route found (nonce sent to a third party). Also confirm `redactResolved` runs on every log write for tokens (addFetchLogInGlobalFetch uses fetchLogRedactor, globalApi:1908-1933; the fetchNative log must be traced in the implementation and T22 covers it).
3. Consumers: list in F1. emotionDecision verified deferred-safe (emotionDecision.ts:105-150, a catch-all around resolve and fetch, but see F3: its globalFetch result path is the one that stays working). Tokenizer.ts:277 is a globalFetch with `Bearer ${apiKey}` and works with restore.
4. Tauri/Android: readEnv checks isTauri first (secretRef.ts:71); the new token branch must be gated `isNodeServer && !isTauri` and the fetchNative `throughProxy` change must not widen `!isTauri` cases. Plan states this (I4, T26). Not otherwise touched.
5. Tests: reproducers and pre-fix expectations are plausible; T10 includes the guard that no response carries the key; T13/T20/T21 are the right consumer-compat and forgery guards. Gaps: add the Horde row to T23 (F1), the throw-versus-result assertion to T18 (F3), the inverted-default test (F2), and the invalid-URL corpus (F5). "DESIGNED, NOT DEMONSTRATED" is honest; the pre-fix runs must be recorded before Gate 2.
6. OQ verdicts: OQ-4 as recommended is unsound (F3). OQ-5 simplify (F4). OQ-6 A sound (F5).
7. Size and stages: one PR with three commits S1,S2,S3 is realistic and the non-bisect-safe note is honest. About 310 production lines and about 1100 test lines is Tier 2 and borderline large for one PR; acceptable because the pieces cannot ship separately. Test-heavy, so split commits by reviewable unit. If F2(a) is taken, S3 shrinks.

## Required plan revisions
1. Add Horde to R9/T23 and replace the 16-file grep with the caller-based enumeration table (F1).
2. Choose F2(a) or F2(b) and add the matching test and mutant.
3. Change OQ-4 to a result for globalFetch and a throw for fetchNative; update T18 and the retry statement (F3).
4. Drop the R4 query refusal (F4) or state the evidence that a hop carries the query.
5. State substitution order against URL parsing and the policy gate; extend T13 (F5, F6).

## Simpler path (advisory)
Make Node resolveSecret fail closed by default and give the proxied helpers an explicit token entry point (F2a). That removes the class "a missed site sends the token" and shrinks the S3 site list to a single behavioural change instead of 16 edits. None else found for the server half, which is already small.

## Accepted and previous-round items
First round, no rebuttals. MC-14201/14203 residuals (hostile script directing the server, upstream echo) are accepted limitations; I checked that nothing in the plan makes them worse, and the F1 nonce disclosure does not touch them.

## Maintainer questions
None.

## Limitations
No tests or pnpm check run (plan review). Findings rest on source reads; no executed reproducer.
