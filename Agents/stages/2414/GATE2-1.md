[EDITORIAL]

# Gate 2 round 1: #2414 server-side `${NAME}` substitution (opus-reviewer)

## Summary

- **Contract reviewed.** The security boundary of the Node server's secret handling.
  - `/api/env-secret` no longer returns values.
  - `${NAME}` is substituted on the server inside `/proxy`, `/proxy2` and the stream jobs.
  - On the page: the deferred-token resolver, its restoration in the proxy transports, and the refusal sites.
- **No SUBSTANTIVE finding.** I found no path by which a resolved env value reaches:
  - the page, a server answer (status, header or body), a server log line, or an error;
  - a redirect target on another origin;
  - an upstream other than the one the request names.
  - The exceptions are the ones accepted in MC-14201 (any destination host) and MC-14203 (upstream echo).
- **No fail-open path.** A literal or a deferred token reaches an upstream only as inert text, never as a value. It fails closed in every case I traced.
- **Tests:**
  - The key reproducers are red on the pre-change base c1ae63c43 for the intended defect (I ran them in a scratch copy).
  - The targeted suites are green on the worktree, and `svelte-check` reports 0 errors.
- **Findings.** Three EDITORIAL documentation findings and one EDITORIAL test-coverage known-limitation (the disclosed T28 gap; it does not block, for the reasons in E4).
- **Two loose ends:**
  - OQ-8 has no record. The implementation follows option A, which needed no code.
  - origin/main has moved past the reviewed base, and the 8 locale files overlap with it.

## Findings

### E1 (EDITORIAL, fix-in-this-PR): the wiki still quotes the old `secretRefUnsupported` text
- **Where:** docs/wiki/API-Keys-from-Environment-Variables.md:231 (error table) and :32 ("fails with the "cannot be used here" error message").
- **Problem:** src/lang/en.ts now reads `Environment variable ${name} cannot be used for this feature on this platform.` (MC-14207). The wiki row still quotes `... cannot be used here: this platform has no access to the server's environment.`
- **Failure scenario:** a user who looks up the message they see on a Node page finds no matching row.
- **Remediation:** quote the new en text in the table row and in the line 32 reference. The S3 hand-back already deferred this until after the reword.

### E2 (EDITORIAL, fix-in-this-PR): "NanoGPT" is listed as refused as a whole
- **Where:** docs/wiki/API-Keys-from-Environment-Variables.md:37 and server/node/readme.md:10.
- **Problem:** NanoGPT chat goes through the key helpers:
  - openAI/requests.ts:593 → `resolveSecretForProxy` → `/proxy2`, so it works on Node with a reference.
  - Only the nanogpt.ts calls refuse: balance, subscription, model providers, subscription models and the model list (nanogpt.ts:66, 78, 130, 143, 172).
- **Remediation:** say "the NanoGPT balance, subscription and model lists". The OpenRouter line already uses this narrower form.

### E3 (EDITORIAL, fix-in-this-PR): the wiki plugin bullet promises more than MC-14201 grants
- **Where:** docs/wiki/API-Keys-from-Environment-Variables.md:261, "The server does not substitute a value for a plugin either: a reference reaches it only from the app's own request code."
- **Problem:** MC-14201 accepts that a hostile plugin or card script on an enrolled page can still have the server send the value to a host it chooses. Two ways it can:
  - by changing where the app's own request code sends a request;
  - by an authorized raw request to `/proxy`.
- **Consequence:** the sentence reads as a guarantee that the record explicitly does not give. The "risks" bullet near the top (line 18) is accurate.
- **Remediation:** reword to match MC-14201. For example: the plugin fetch refuses a reference, but a script that can change where the app sends a request can still have the server put the value into it.

### E4 (EDITORIAL, known-limitation): T28 has no consumer rows for modellist, tokenizer 277, DeepL and the emotion decision
- **Judgement: acceptable, non-blocking.**
  - **The failure is fail-closed.** If any of these four resolver swaps regressed to `resolveSecret`:
    - Node `resolveSecret` throws `unsupported` before any network call. T14b covers this; I ran it red on base, where it returned the value.
    - The regression therefore surfaces as a refused feature, never as a leaked value or a literal.
  - **I checked each swap against source.** Each key lands only in a header or a whole query value of a non-`internal` `globalFetch`/`fetchNative` call:
    - modellist.ts:663 (`?key=` on fetchNative GET), :673 and :681 (headers);
    - tokenizer.ts:283-287 (globalFetch `authorization: Bearer`);
    - translator.ts:220-226 (globalFetch, `DeepL-Auth-Key`);
    - emotionDecision.ts:131-133 (globalFetch via `p.fetch`, Bearer).
  - **The transport is tested generically:**
    - T16: a Google-shaped `?key=` on both transports, raw and via `searchParams`;
    - T15: wavespeed header; T17: fetchNative GET/POST through `/proxy2`.
- **PR body line:** "T28 rows for modellist, tokenizer (Gemini count), DeepL and the emotion decision are not written; a revert of their one-line swap would show as `unsupported` on Node, never as a leak."

## Maintainer questions

None.

## Non-blocking improvements

- **N1. The local-network route of `globalFetch` is untested with a token.** My mutant MX11 restored nothing on that route: it sent `url, requestArg` instead of `proxyUrl, proxyArg` at globalApi.svelte.ts:1885. It survived globalApi.deferredSecret.svelte.test.ts (38/38 pass).
  - The current code is correct.
  - A regression would send the token text to the LAN host: the nonce leaks, the value does not, and the request fails authentication.
  - Fix: one test row (`networkRoute:'local_network'`, LAN URL, token header → `/proxy2` gets `${NAME}`) kills it.
- **N2. The leftover scan reads the whole body on every request.** `restoreDeferred` runs `bodyText(body)` once a nonce exists: `JSON.stringify` of object bodies, `TextDecoder` of binary bodies. It does this on every non-internal request of a Node page.
  - Large binary bodies cost an extra full decode and a transient copy.
  - Fix, only if profiling shows it matters: skip the scan when the request carries no token in its headers or URL. Body tokens still need the scan to be refused, so weigh that before changing it.
- **N3. The T10 job-WS-error leg is missing** (disclosed by S1). By reasoning, the job error event carries `${error}` from `requestOnce`/`requestChecked`, and none of those messages carry header values or the query: connect/DNS/TLS errors name the host and port, and the timeout and abort messages are fixed. This is reasoning, not execution.

## Rebuttals from the previous round

None. This is round 1 of Gate 2.

## Falsification trace (per brief item)

### (1) Value reaching the page, an answer, a log, an error, a redirect or a third party
- **Route.** server.cjs:1701-1707 reads no env and no body: auth, then `Cache-Control: no-store`, then 404 `{"error":"unavailable"}`. Nothing else in server/node reads a resolvable name; `isResolvableEnvName` is used only at :1502. secretRef.ts no longer has a Node branch in `readEnv` (:77-87).
- **Refusal.** envSecretRef.cjs:21-33 carries the name only, at every throw site (:47-53, :69-71). server.cjs:1484-1487 sets only the marker header.
- **Errors.**
  - `forwardProxyRequest` (:1157-1178): policy body, a fixed abort message (504) or `next(err)`.
  - The error handler (:3321-3329) logs `req.path` (no query) and `error.message`, and answers a generic body.
  - Node `http` errors for a request whose header value is pre-validated and whose URL is valid name the header name, host or port, never a value. This is reasoning.
  - Executed: T10 checks raw, percent-encoded and JSON-escaped forms in answers, headers and `fixture.output()`.
- **Redirect.**
  - The Location is never substituted.
  - A cross-origin hop deletes the `substitutedHeaders` names as well as `CROSS_ORIGIN_CREDENTIAL_HEADERS` (:1072-1080).
  - Jobs use `maxRedirects: 0` (:1275), so dropping the job's substituted-header list at :1671 has no effect.
- **Upstream marker.** `risu-secret-ref-error` is stripped from proxied answers (:1127) and from job `upstream_headers` (:1280), so an upstream cannot forge the page's coded-refusal reading. The page also requires that a name the request carried is in the refusal (globalApi :2105-2115).
- **Page log.** Tokens are registered via `registerSensitive(token,'${NAME}')` (secretRef.ts:155-158), and `fetchWithProxy` logs the restored URL and arg. Executed: T22 passes.

### (2) Fail-open
- **Unset, disallowed, empty, control-character or non-Latin-1 values** are refused atomically before I/O (envSecretRef.cjs:46-75). CR/LF are covered by `CONTROL_CHARACTERS` plus `validateHeaderValue`.
- **Non-grammar `${...}`** is forwarded as literal text. That is OQ-6 A, and it is not a value.
- **A URL that does not parse** gets no substitution and no env read (server.cjs:1494-1500). Executed: T13 server leg, with an unset name so that a mutant becomes visible.
- **Joined duplicate headers** (`sanitizeOutboundHeaders` joins with ", ") can never form a whole reference, and the tripwire sees each value separately.
- **Deferred tokens reach an upstream only as text**, in three cases:
  - an `internal` request (by design);
  - a token from another session;
  - the N1 regression class.

### (3) Nonce and plugins
- The nonce is module-private: 16 random bytes, created lazily, never exported (secretRef.ts:187-198). `resetSecretRefState` has no production caller (grep: 0 non-test callers).
- Plugin-facing transports pass `internal`, so they skip restoration (globalApi :1862, :3178). The tripwire runs before restoration on every request (:1826, :3166).
- No plugin provider receives a key: request.ts:1211-1227 passes only prompt and parameters.
- `libraryNativeFetch` (internal) has no resolver caller.
- The residual exposure (scripts that redirect the app's own requests) is MC-14201 and has not been reopened.

### (4) Caller completeness
- **Search:** `\b(resolveSecret|resolveSecretForProxy|sendKeyLine|sendArgKey|leaseArgKey|sendPinnedOr|leaseRequestKey|resolveRequestKey|resolveImageKey|inPageKey)\b` over src, non-test.
  - Raw count: 74 lines. Listed: all, in the grep output. COMPLETE for these names.
- **Each ForProxy or helper site goes to a non-internal `globalFetch`/`fetchNative`**, with the key only in a header or a whole query value:
  - stableDiff 414/455/684/742/801/887-968;
  - tts 336/388/598;
  - memory modules (hypav2:96, supaMemory:259, contextualEmbedding:51/82, hypamemory:136/149, hypamemoryv2:480/502);
  - ollama:33, modellist, tokenizer:283, translator:220, emotionDecision:131.
- **Bare `fetch(` in src/ts/process/request:** only Horde (request.ts:1798, 1821, 1823), behind `inPageKey` at :1788.
- **Bedrock** (`plainFetchForce`, anthropic.ts:544) is behind `inPageKey` at :459.
- **The remaining `resolveSecret` sites** (nanogpt, openrouter, tts 232/422/661/681, tokenizer 233, translator 261 DeepLX, stability 496, PlaygroundSubtitle, vertexToken 190) throw `unsupported` on Node by construction.
- **Only the two transports call `/proxy2` and the job route:** grep for `risu-header|proxy-stream-jobs|getProxy2Url()` finds only globalApi.

### (5) Platforms
- **Tauri/Android:** `onNodeServerPage()` is false, so the resolvers behave as before. With no nonce, `restoreDeferred` returns copies and `restoreDeferredRequest` returns null.
- **Plain web:** `unsupported`, as before.
- **Old bundle:** the uniform 404 maps to `unavailable` in the old code.
- Executed: T26 and T27 pass.

### (6) Tests
See Evidence. They are not mock-heavy in any way that matters:
- The server legs run the real `server.cjs` child against loopback targets.
- The page legs run the real `globalFetch`/`fetchNative`, with the platform mocked and global `fetch` as the wire.

### (7) Routes
- Auth comes before the body on every route (`authBeforeBody(checkAuth)` unchanged; nodeBodyBeforeAuth passes).
- Substitution runs after `checkAuth` and `readProxyRequest`.
- On jobs, the gate runs before substitution (:1632 then :1670).
- `/proxy` GET without `risu-header` substitutes the headers the sanitizer keeps. Executed: T4.

### (8) Docs and copy
- E1, E2 and E3 above. The readme line is otherwise accurate.
- **ui-copy review questions** for the one changed string (en and 7 locales):
  - Q2: the key and the `${name}` interpolation are unchanged; localeParity passes.
  - Q3: nothing is lost (the old text carried no remedy).
  - Q5: no new caveat is added.
  - Q9: other users of `unsupported` remain true: plain web, a token on the userscript or localhost route, a token misplaced in body or path.
  - Q7: no test pins the old text. secretRefProviders uses `unsupportedText()` from the language table; a grep for the old phrase in src finds none.
  - The Korean wording keeps the maintainer's term style.

## Evidence

All commands were run 2026-12-21. Snapshot:
- **Worktree:** C:\Projects\RisuAI\.claude\worktrees\envsecret, HEAD c1ae63c43, with the uncommitted diff (55 modified and 8 untracked entries, as listed in `git status --short`).
- **Runtime:** node from PATH, vitest 4.1.12, node_modules junction → C:\Projects\RisuAI\node_modules.

1. **Targeted suites, worktree.**
   - Command: `node node_modules/vitest/vitest.mjs run` over envSecretRef, nodeEnvSecretSubstitution, nodeEnvSecret, globalApi.deferredSecret, secretRefParity, secretRefRefusals, secretRef, vertexToken, secretRefProviders, nodeAuthFailClosed, nodeBodyBeforeAuth, keyRotation, secretRefMedia, secretRefMemory and secretRefText.
   - Result: exit 0, 15 files, 665/665 passed (g2\run1.txt).
2. **Adjacent tests:** localeParity, nodeRoutesUnchanged, nodeAssetRoute, nodeProxyHeaders and globalApi.secretRef. Exit 0, 5 files, 92/92 (g2\run2.txt).
3. **Type check:** `svelte-check --tsconfig ./tsconfig.json` with an 8 GB heap → `12075 FILES 0 ERRORS 9 WARNINGS`. The warnings are pre-existing: tsconfig overwrite notices and harness tests (g2\check.txt).
4. **Red on the pre-change base.**
   - Setup: `git archive c1ae63c43` (src, server, patches, docs/design, configs) extracted to g2\base, with a node_modules junction. The new and edited test files were copied in.
   - Result: exit 1, 98 failed of 332 (g2\red1.txt). Behavioural failures on the intended defect (not import errors):
     - nodeEnvSecret route: `expected 200 to be 404` (T1);
     - secretRef "Node value never read by the page": resolver returned `'sk-live-0123456789abcdef'` (T14b);
     - vertexToken: `unavailable` vs `unsupported`, because base resolves through the route (T24);
     - nodeEnvSecretSubstitution: 17/20 failed. T2-T7, T9 (`x-custom-key` reached B as the literal) and T10/T11 legs got the literal or a relayed header;
     - secretRefProviders: Horde, Bedrock and risu/free got the route's `unavailable`;
     - secretRefRefusals: refusing rows answered `unavailable` (base route), and proxied rows had no token;
     - deferredSecret T18(c): base threw a SecretRefError out of the no-try consumer.
   - Many deferredSecret and secretRef rows fail on base only through missing exports. They count as guards for the new API, not as defect reproducers.
5. **Reviewer mutants**, run in g2\base after overlaying the worktree's changed files (head sanity first: 58/58 pass). Script g2\mutants.ps1, results g2\mutants.txt. Files were restored byte-for-byte; hashes are equal to the worktree.

| mutant | result |
|---|---|
| MX6 job query not substituted (`url = jobRequest.urlParam` removed) | KILLED by S1-T5 |
| MX9 job given `url`, not `sendUrl` | KILLED by "local-network stream ... carries the reference" |
| MX10 `/proxy2` risu-url uses `url`, not `sendUrl` | KILLED by "a referenced key goes through /proxy2" |
| MX11 globalFetch local-network route sends the unrestored request | SURVIVED (N1) |

6. **Diff hygiene.**
   - No `.only`/`.skip` or mutant remnants in the diff or the untracked files.
   - No file with mixed line endings among the changed and untracked files.
   - `git status --short` count is unchanged after my runs (63 lines).
7. **Base drift.** origin/main is now 3693a4d6. Its diff from c1ae63c43 overlaps this change only in the 8 src/lang files. Re-run localeParity after integrating it.

## Open items (non-blocking)
- **OQ-8 has no record.** Non-streaming chat retries a coded 400 up to `requestRetrys` times; each retry is answered locally (request.ts:527-553, no `failByServerError`). This is option A, with no code. Record that disposition in the stage handoff or the PR.
- **Process note.** S2 and S3 ran their mutants in place in the worktree and restored them; ownership.md says mutants are scratch-only. I found no remnants (Evidence 6). This is not a finding on the diff.

## Accepted limitations checked (not findings)
- **MC-14201** (any destination host): substitution is not bound to a host. I checked that the invariants hold: the value stays out of page JS and every server answer. The trigger is not fired.
- **MC-14203** (no response scrub): an upstream echo of the value is not scrubbed. The server strips only the marker header.
- **MC-14202, MC-14206, MC-14208:** the refusal sites answer `unsupported` before any request.

## Artifacts (scratch, outside the repository)
- C:\Users\yor42\AppData\Local\Temp\risu-2414\g2\base\ (pre-change archive plus test overlay, later overlaid with the head files; node_modules junction to C:\Projects\RisuAI\node_modules. Delete only the junction first, never recursively through it.)
- C:\Users\yor42\AppData\Local\Temp\risu-2414\g2\base.tar
- g2\run1.txt, run2.txt, check.txt, red1.txt, mutants.ps1, mutants.txt
