# #2414 stage handoff: Node /api/env-secret returns no value; server-side `${NAME}` substitution

Refs #2150, #2260, #2395. Rulings: MC-14200..MC-14209 (`Agents/mc/envsecret.md`). Plan: `PLAN.md` (Gate 1 accepted round 2). Gate 2: `GATE2-1.md` ([EDITORIAL], all fix-in-PR items applied).

## What changed
- Server (`server/node/envSecretRef.cjs`, `server.cjs`): `/api/env-secret` answers a uniform 404 for every client (still behind auth). `/proxy2`, `/proxy` and stream jobs substitute whole-value `${NAME}` references in headers and URL query after the URL parses; an unresolvable reference fails closed with a coded 400 before any I/O; a cross-origin redirect drops substituted header names.
- Page (`secretRef.ts`, `globalApi.svelte.ts`, `secretKey.ts`): on a Node page `resolveSecret` throws `unsupported`; `resolveSecretForProxy` returns a per-page-nonce deferred token only for proxied paths; plugin wrappers never restore it. `globalFetch` returns a failure result; `fetchNative` throws `SecretRefError`.
- Refusing sites on Node (MC-14202, 14206, 14208): bare-fetch features, Vertex, Bedrock, Stable Horde, localhost plain-fetch and userscript routes.
- Copy: `secretRefUnsupported` reworded in en and 7 locales (MC-14207). Docs: wiki page and `server/node/readme.md`.

## Decisions by the orchestrator
- OQ-4: `globalFetch` returns a result, `fetchNative` throws. OQ-5: header drop only, no query refusal. OQ-6: non-grammar `${...}` is forwarded unchanged. OQ-8: non-streaming chat retries a coded 400 up to `requestRetrys` times; each retry is answered locally; accepted, no code.

## Verification
Targeted vitest runs by the coders (S1 113 tests, S2 78 files 1898 tests, S3), mutants killed per the coder reports, `svelte-check` 0 errors. One load flake in `ChatBody.translatorModuleWait` passes alone.

## Leftovers
- T28 consumer rows for modellist, tokenizer (Gemini count), DeepL and the emotion decision are not written; a revert of their one-line swap shows as `unsupported` on Node, never as a leak (Gate 2 E4, accepted).
- Paired-runner refusal of substitution is #2395 S3a/S3b work; seam is the one `substituteReferences` call in `server.cjs` (MC-14209).
- A server-side Bedrock signer and moving bare-fetch features through the proxy are not built; new product questions if wanted.
