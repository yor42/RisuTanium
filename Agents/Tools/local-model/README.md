# local-model

Lets tests, PC rows and device rows use the maintainer's local llama.cpp router (OpenAI-compatible; on 2026-12-05: `http://127.0.0.1:9931`, model `Qwen4-35B-A3B-Q4_K_M`, 100352 context, RTX 3090 holding about 23.9 of 24 GB, `--jinja`, replies carry `reasoning_content`). Plain Node ESM plus one vitest runner. Not application code; nothing in `src/` imports it; `pnpm test` does not collect it. Synthetic prompts only, no keys, **localhost only** (a non-loopback `LOCAL_MODEL_URL` is refused before any request). The harness never starts, stops or reconfigures the server: health, model list and ordinary completions only.

## Files

| File | Use |
|---|---|
| `config.mjs` | `resolveConfig(env)` and `probe(cfg)`. Env: `LOCAL_MODEL_URL` (default `http://127.0.0.1:9931`), `LOCAL_MODEL_NAME` (default: the model reported loaded), `LOCAL_MODEL_TIMEOUT_MS` (120000), `LOCAL_MODEL_MAX_REQUESTS` (60, hard cap per run). |
| `probe.mjs` | `node Agents/Tools/local-model/probe.mjs`. Exit 0 plus one JSON line (`model`, `loaded`, `contextLength`, `healthMs`); exit 1 with a one-line reason when the server is down, unhealthy or lacks the model; exit 2 for a bad configuration. Use it as the first step of any row that needs the model. |
| `client.mjs` | One chat completion with the request cap. Records latency, prompt and completion tokens, llama.cpp `timings.predicted_per_second`, `finish_reason` and `reasoning_content` length. The answer is `content` with any inline `<think>` block removed and is **never** taken from `reasoning_content`: a reply cut off inside its reasoning (`finish_reason: length`, empty content) shows as an empty answer, so give rows enough `max_tokens` (the runner uses 2048 to 3000). |
| `run.harness.ts` | The runner (below). |
| `vitest.config.ts` | Config for the runner only (happy-dom like the repo's tests, which keeps Node's `fetch` for loopback). |
| `relay.mjs` | Loopback relay for the phone route (below). |
| `selftest.mjs` | Offline tests of config, probe, probe CLI, client and relay against an in-process mock: `node --test Agents/Tools/local-model/selftest.mjs`. `LOCAL_MODEL_LIB_DIR=<dir>` loads a mutant copy of the four modules. |

## The runner

```powershell
node Agents/Tools/local-model/probe.mjs
$env:LOCAL_MODEL_OUT = "$env:TEMP\local-model-out"      # absolute, outside the repo (default as shown)
node node_modules/vitest/vitest.mjs run --config Agents/Tools/local-model/vitest.config.ts
```

Rows (results are tagged MEASURED; assertions are loose: a status, a non-empty answer, a keyword, a label inside the offered set; never exact text):

| Row | Path | Assertion |
|---|---|---|
| U1, U2 | the app's real `assembleUtilityPrompt` (Utility conversation messages), single and multi-turn | answer matches the keyword (`pong`, then `blueberry` recalled from an earlier turn) |
| C1 | **harness-composed** summary request (the app has no compaction request builder yet, so this measures the model on that shape, not an app path) | answer non-empty, shorter than the transcript, at least 2 of 3 planted facts kept |
| D1.1 to D1.4 | the app's real `runEmotionDecision` with `prepareLabels`, `buildDecisionBody`, `parseDecisionChoice` and its timeout/abort handling; the injected `fetch` seam receives the real Decisions-API body for `DECISION_URL` and answers it with a local chat completion (the local server has no Decisions API) constrained to the label set by a JSON-schema enum | every item is a `pick` inside the offered set, at least 2 of 4 equal the gold label (accuracy is reported, not tuned to) |
| D2 | the request cap (the spend-guard analogue: `LOCAL_MODEL_MAX_REQUESTS`) | the second request over a cap of 1 is refused before sending |

The report `local-model-report.json` holds the probe result, hardware (CPU, RAM, GPU memory used at start), request count and one row per request: `ms`, prompt and completion tokens, `tokensPerSecond`, `reasoningChars`, `answerChars`, `finish`.

First real run, 2026-12-05 (this PC, i9-13900KF, 64 GiB, RTX 3090, model resident): 7 requests, all rows passed. Single-turn rows took 0.4 to 0.5 s at 105 to 119 tokens/s; the 917-token compaction-shaped prompt took 1.8 s (165 completion tokens); the four decision-shaped calls took 0.52 to 0.63 s each and matched 4 of 4 gold labels. `reasoning_content` was present on every row (47 to 255 characters) and never leaked into an answer. Best-case hardware: a lower bound, not a phone or hosted number.

## Reaching it from the Note 9 (documented, not run here)

The device guard allows `adb reverse` only as `tcp:<own port> tcp:<own port>`, so `reverse tcp:9931 tcp:9931` is refused (9931 is not one of the session's own ports). Use the relay on an own port from the phone lease range (the lease grants it; phone 1 `6270-6309`, phone 2 `6310-6329`):

1. On the PC, with the lease held: `node Agents/Tools/local-model/relay.mjs --listen <own port>` (run it in the background, record its PID, kill only that PID at the end).
2. Through the guard only: `node C:\Projects\RisuAI\Agents\Tools\device-guard\adbg.mjs --serial <S> --log <run>\adb-commands.log --own-ports <P> --own-package io.github.yor42.risutanium -- reverse tcp:<P> tcp:<P>`, and `reverse --remove tcp:<P>` at the end.
3. Put `http://127.0.0.1:<P>/v1` as the provider endpoint in the app (synthetic profile, no key). Turn Wi-Fi off first when the row must prove the model is reached over USB only.
4. Unverified: whether the Android WebView accepts a cleartext `http://127.0.0.1` provider URL, and what the app's own request path does with a loopback host. If a row needs them, the device-runner records it as MEASURED or UNKNOWN; do not widen any app allow-list from a row.

Every phone row that uses the model goes through the leased device-runner and the guard verbs; this folder runs no device row.

## What a PC perf row must record while the model is loaded

The model holds about 23.9 of the RTX 3090's 24 GB. Any PC perf row taken while it is loaded (GPU, WebGL/canvas, WebGPU, Vulkan or large-texture work, anything memory-bound on the GPU) must say "local model loaded, GPU about 23.9 of 24 GB used" and record `nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader` at the start; otherwise the number is not comparable to a row from a clean GPU. Inference itself also loads the CPU and GPU while a completion runs, so do not run perf rows during a runner execution. Say so in the row, and prefer a clean-GPU run when the row is a baseline.
