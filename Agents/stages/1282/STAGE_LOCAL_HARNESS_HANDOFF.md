# STAGE HANDOFF: #1282 local-model harness (Refs #1282)

Branch `claude/local-model-harness`, base origin/main 31355f531. PR: see lane A message. MC entries: `Agents/mc/1282-local.md` (MC-7760 to 7763).

## What was built (all under `Agents/Tools/local-model/`, plus two doc rows)

- `config.mjs`: env config (`LOCAL_MODEL_URL`, `_NAME`, `_TIMEOUT_MS`, `_MAX_REQUESTS`), loopback-only URL check, `probe()` (health, model list, loaded status, context).
- `probe.mjs`: CLI; exit 0 JSON line, 1 server down/unhealthy/no model with a clear message, 2 bad config.
- `client.mjs`: chat completion with request cap; tokens, latency, tokens/s, finish, `reasoning_content` length; reasoning never used as the answer.
- `run.harness.ts` + `vitest.config.ts`: runner. U1/U2 via the app's `assembleUtilityPrompt`; C1 harness-composed summary request (app has no compaction builder); D1/D2 via the app's real `runEmotionDecision` with an injected fetch that answers the Decisions body with a local schema-constrained chat completion; request-cap row.
- `relay.mjs`: loopback relay so a leased Note 9 can use `adb reverse tcp:<own> tcp:<own>` (the guard refuses 9931).
- `selftest.mjs`: 8 node:test checks with a mocked server.
- Docs: `Agents/Tools/local-model/README.md`, a section in `Agents/Tools/README.md`, a bullet in `docs/workflow/live-checks.md` (no doc ownership rule blocked either).

## Evidence

- Real run 2026-12-05 against 127.0.0.1:9931 (Qwen4-35B-A3B-Q4_K_M, ctx 100352): vitest 5 tests passed, 7 requests; U1 496 ms / 105 tok/s, U2 420 ms, C1 1803 ms (917 prompt, 165 completion tokens, 3/3 facts), D1 4/4 gold, 518 to 626 ms each; reasoning_content on every row, 47 to 255 chars. Probe real: exit 0; against a dead port exit 1 with message. Relay real: probe through it returned the model.
- Selftest: 8 pass. Red-before-green mutants (scratch copies via `LOCAL_MODEL_LIB_DIR`): M1 no loopback check (3 fail), M2 no health check, M3 reasoning used as answer, M4 no cap, M5 down exits 0, M6 any model accepted, M7 relay dials wrong port: each makes at least 1 test fail.

## Unresolved / leftovers

- No device row was run. Owed if wanted: WebView cleartext to `http://127.0.0.1:<own port>/v1` and the app's provider path with a loopback host (UNKNOWN). Any app allow-list change is a maintainer security choice (not made).
- The runner does not feed #1282's larger approve-eval set; the local model could be added as a leg of `Agents/Tools/approve-eval` later (needs the approve-eval decision/chat-judge prompts through `client.mjs`).
- Local model numbers are best-case desktop hardware, not Note 9.

## Next stage

None queued. A follow-up session wanting the Note 9 route starts from the README section "Reaching it from the Note 9" and a held lease.
