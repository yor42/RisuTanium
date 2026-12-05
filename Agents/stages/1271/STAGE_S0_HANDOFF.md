# #1271 stage handoff: S0 interceptor suppression on every channel

## Completed

- PR on branch `claude/1271-s0` (Refs #1271). Plan: `Agents/stages/1271/PLAN.md` S0 section, C1-C3, M1-M7.
- `bodyInterceptors.ts`: the one interceptor loop (`forEachBodyInterceptor`) calls nothing for a registered signal, so `runBodyInterceptors` (globalFetch, fetchNative) and `notifyBodyInterceptors` (Gemini `meta_gemini`, `meta_gemini_stream`) both honour suppression.
- `anthropic.ts`: Bedrock passes the run signal; the Claude batch-cancel POST stays signal-free (it outlives the Stop) but goes out without its interceptor kind when the run is suppressed (MC-7931).
- `request.ts`: the Ollama cloud fetch is built per request and hands `fetchNative` the run signal (`runSignal ?? init.signal`).
- `interceptorSuppression.ts`: doc comment only.
- Tests: `bodyInterceptors.test.ts` (C1), new `interceptorChannels.test.ts` (C2 channel table driven through the real transport, C3 source scan), `interceptorSkip.test.ts` meta_gemini pin flipped to no call (MC-7930).

## Decisions

- MC-7930, MC-7931 (`Agents/mc/1271-s0.md`).
- The real kind inventory is 20 `interceptor` kinds + 2 notify kinds, not the plan's 17 + 2: three quoted-key batching kinds (`anthropic_batching_status`, `_results`, `_cancel`) were missed by the plan's count. status/results are GETs (fetchNative calls no interceptor for GET) and are exempt rows; cancel is a driven row.

## Gate record

- Gate 1: the plan's (see STAGE_HANDOFF.md).
- Gate 2 round 1, opus-reviewer: [REJECT] on one test defect (the C3 scan survived three mutants: shorthand site, non-literal notify kind, notify row deleted); source change confirmed correct; F2-F6 editorial. All remediated.
- Gate 2 round 2, fresh opus-reviewer: see the PR body.

## Known limitations (in the PR body)

- Ollama cloud: the run signal replaces the SDK's own signal for any run that carries one, so an SDK-internal `abort()` would no longer cancel the native fetch; request.ts never calls it.
- A plugin granted fetch logs still reads logged request bodies of suppressed runs (PLAN Risks, opus F4); not a body interceptor.
- C2 drives the JS transport with a fake page fetch; no native path exercised.

## Next stage

S1 (dormant engine seam), its own session after this PR merges: PLAN.md S1, T-rows, stage table. S1 registers Hybrid runs through `suppressInterceptorsFor`; every channel now checks that signal. C3's table must gain a row for any new interceptor kind.

## Unresolved

- None. Device rows: none (S2 owns D1-D9).
