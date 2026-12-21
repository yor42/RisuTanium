[EDITORIAL]

# Gate 1 round 2, #2414 plan r2

Reviewer: adversarial-reviewer. Worktree envsecret at c1ae63c43. Plan Agents/stages/2414/PLAN.md r2; rulings MC-14200..14208 are not relitigated. Read-only review. No tests were run, and no scratch files exist besides this report. Findings come from source reads and greps (reasoning, not executed reproducers).

## Summary
All six round-1 findings are closed in the plan text and tests. I found no SUBSTANTIVE defect. My own enumeration of callers and bare fetches matches the plan's table. The inverted default (F2a) removes the failure class "a missed site sends the token". One cheap hardening (E1) and two small clarifications (E2, E3) are recorded as EDITORIAL. OQ-8: accept A.

## Round-1 closure
- F1 CLOSED.
  - Horde is in R8 (`inPageKey` at request.ts:1787, bare fetch 1797), in T23 and in M19.
  - The caller-based table is present.
  - I re-ran the caller grep over src, non-test, for resolveSecret, resolveSecretForProxy, sendKeyLine, sendArgKey, leaseArgKey, sendPinnedOr, leaseRequestKey, resolveRequestKey, resolveImageKey and readEnv. Every hit is a row in the table. This was a different query from the plan's.
  - I also grepped every importer of `secretRef`: the extra importers use only isSecretRef, SecretRefError, assertNoSecretRef, redactResolved, registerSensitive or blankSecretRef. COMPLETE for those names.
  - I grepped bare `fetch(` under process/request. The only keyed hits are Horde 1797, 1820 and 1822. `globalThis.fetch` at request.ts:222 is the local Ollama client, which has no key.
  - The table also lists `risu/free`, which the round-1 list lacked.
- F2 CLOSED, option (a).
  - Node `resolveSecret` throws `unsupported`. A missed site fails closed; the only error left is handing a non-proxy site a ForProxy resolver or a helper.
  - Every helper consumer other than Horde, Bedrock and `risu/free` ends in globalFetch or fetchNative. I re-opened anthropic 619/625 and google 497-533; the key is a whole header value or a query value there.
  - T14b and M18 cover it.
- F3 CLOSED.
  - globalFetch returns `{ok:false,status:400,data}` through its catch-all (globalApi:1892-1894). fetchNative throws.
  - T18 (a-d) has the no-try hypamemory row.
- F4 CLOSED. The query refusal, the 502 leg and M6 are gone. The header drop and the Location rule stay (T9, M23, M24).
- F5 and F6 CLOSED.
  - R2 states the order: parse the URL, substitute, then `gateProxyUrl`. For jobs it is the gate first, then substitution.
  - The tripwire raw-query fallback closes the browser and Node parser divergence.
  - T13 covers URLs that `new URL` rejects. T4 covers `/proxy` GET with raw headers.

## Independent falsification
- **Inverted default.** The only sites that can still reach the token are the ForProxy and helper sites. All of them reach globalFetch or fetchNative, so restoration happens before the token leaves the page.
  - Restoration is placed after `assertNoSecretRef` at globalApi:1826 and 3100. The token is not reference-shaped, so the tripwire passes it.
  - fetchWithProxy at 2094-2108 and the `/proxy2` branch at 3504-3511 serialise `arg.headers` and `headers`, so the restore must act on the copy that feeds them. R7 and T20 state this.
  - fetchNative on Node today takes `throughProxy=false` (3140), which is a bare fetch. The plan forces the proxy only when a token is present, gated on `isNodeServer && !isTauri`. Tauri and Android stay unchanged (I4, T26, M20).
- **Nonce disclosure to third parties.** No path found. Horde, Bedrock and `risu/free` are the only helper consumers that are not proxied, and all three get `inPageKey`. Logs go through `registerSensitive`. See E1 for the remaining trust boundary.
- **Forgery.**
  - A forged or zero-nonce token is sent verbatim (A6, T21).
  - A plugin or preset literal `${NAME}` is refused by the tripwire.
  - The server grammar is a subset of the tripwire grammar (I1, T13).
- **Fail-open.** Every unresolvable in-grammar reference gives a 400 before any I/O (R3). A non-grammar `${...}` is forwarded as a literal, which is harmless (OQ-6 A, T8).
- **Redirect.** Only headers cross a hop, and the plan drops them on a cross-origin hop (R4, M23).
- **Tests.**
  - T10 is the guard that no response carries the value. It has a pre-fix reproducer leg on the route.
  - The red-before-green set is credible: T1, T14b, T15, T15b, T17, T23, T24 and T25 fail pre-fix at `/api/env-secret` or at a bare fetch.
  - The plan states "DESIGNED, NOT DEMONSTRATED". The pre-fix runs still need recording before Gate 2.
- **Size.** About 320 production lines and 1100 test lines in three commits is large for one PR but justified: each commit fails closed (S1, S1+S2), so there is no bisect hazard.

## Findings

### E1 EDITORIAL (known-limitation, or fix-in-this-PR if cheap): gate restoration on `internal === undefined`
- Evidence: src/ts/network/untrustedFetch.ts:41-44 and 124-126. Both plugin wrappers always pass `internal` into fetchNative and globalFetch.
- Concern: restoration runs inside those same functions (R7), after the tripwire. A script that knew the page nonce could send `Bearer risu-deferred-<nonce>-NAME` through an untrusted wrapper. The tripwire would not see a reference, and restoration would turn it into `${NAME}`, which the server substitutes. I found no path that discloses the nonce. Plugins see only `${NAME}` in the log, `getFetchLogs` and messages (I2, T22), so this is defence in depth and I find no concrete exploit. The nonce's secrecy is the only barrier, and MC-14201 already accepts a hostile script that has a reference.
- Suggested revision: skip restoration when `internal` is set (the untrusted callers always set it). Add a T21 leg that gets a real token from `resolveSecretForProxy` and sends it through `untrustedGlobalFetch`; the token must arrive verbatim. That test needs the real nonce; T21's zero-nonce leg does not cover it.

### E2 EDITORIAL: pin the page restore's scheme set to the server's
- R7 says "optional scheme" and R2 limits the server to `Bearer|DeepL-Auth-Key|Key|Token`. The page must use the same pattern as `SCHEME_PREFIX_PATTERN` (secretRef.ts), or a header such as `Basic <token>` becomes `Basic ${NAME}` and the upstream gets a literal. This is harmless but confusing. Add the set to T13's corpus.

### E3 EDITORIAL: state the server-side name charset check in T7
- Not a defect. T7 already covers `${PATH}` and unlisted names; just keep the page-side `secretRefName` and server `isResolvableEnvName` agreeing on `[A-Z0-9_]` in the T13 corpus.

## OQ-8 verdict
ACCEPT option A (bounded local retries).
- I checked the claim in the plan's "CLAIM for the implementer". request.ts:527-553 retries a non-`noRetry` failure up to `requestRetrys`, and only `failByServerError` adds a sleep (540-545).
- The only `failByServerError` set in google.ts (565-580) sits behind `fallBackGemini`, which is called only on `RESOURCE_EXHAUSTED` text (657, 713). The anthropic ones key on `overload` (1130, 1139). The coded text contains neither, so there is no sleep and no Gemini recursion.
- Each retry is local with no upstream I/O. Option B adds code at the security edge for a latency-only gain.
- Record the choice in the PR body. No product ruling is needed.

## Simpler path (advisory)
None found. F2(a) was the simplification and the plan took it. The server half is small.

## Maintainer questions
None.

## Rebuttals from the previous round
No rebuttals were supplied. The dispositions F1-F6 in the plan are ACCEPTED, as shown above.

## Limitations
Plan review only. No command was executed beyond greps and reads. Enumeration is COMPLETE for the names and the `fetch(` pattern in the paths listed; absence beyond those queries is not proved. I read the plan's inherited downstream line numbers (stableDiff, tts and others) only through the caller grep, not line by line.
