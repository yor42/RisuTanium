# emotion-eval

Measurement harness for #976: how well do the emotion-image classifiers pick a label, how fast, and at what token cost. Plain Node ESM, no application code, nothing in `src/` imports it, nothing here is collected by `pnpm test`. Synthetic replies only; no real chat, card or user data.

## What it measures

| Method | What it copies or does |
|---|---|
| `C2-submodel` | The app's `emotionProcesser === 'submodel'` call: the default prompt, the shuffled label list, the one-shot `happy` example, the whole reply as input, `max_tokens` 30, and the app's output parse (exact match, then first label contained in the output, then `neutral`, else no change). |
| `C1-embedding` | The `'embedding'` path: embed `emotion:<label>` and the whole reply, cosine, top-1. `--history` adds the app's recency penalty over the last five picks. |
| `constrained-lastN` | A cheap call over the last N sentences with a JSON-schema `enum` output (`response_format`), N from `--last-n` (default 2). `--constrained-mode none` drops the schema to measure a provider that cannot take one. |
| `decision-lastN` | Microsoft Decision-1.1 / TypeSafe Jev 1.14 through OpenRouter's Decisions API. Needs `OPENROUTER_API_KEY` and `--spend-ok`; a dry run otherwise. See "Decision leg". |

Dataset (`dataset.mjs`, 190 items, seed 1337): label sets `basic7` (7 labels, 7 languages: en, ko, ja, es, fr, de, zh), `custom6` (outfit/action labels `blush, sleepy, cooking, battle, swimming, crying_hard`; en, ko, ja) and `goemo28` (28 GoEmotions-style labels; en). Each label has a `clean` item (a neutral lead sentence, then the cue) and a `shift` item (a cue of a different label first, then the target cue). Gold is the emotion of the last cue, so `shift` is where reading the whole reply and reading only its tail disagree. Per-language and per-kind accuracy, and a per-item `items` list (id, gold, predicted; no text), are in the JSON.

## Running it

Run from the repository root. Output goes to a folder outside the repository (`--out`, default `%TEMP%\emotion-eval-out`); the run refuses a path inside the repo.

```powershell
# plumbing check against the offline mock (no model, no network)
node Agents/Tools/emotion-eval/selftest.mjs

# real run against any OpenAI-compatible server (local llama.cpp/Ollama/LM Studio, or a hosted one you chose)
$env:EMO_API_KEY = '<only if the endpoint needs one>'
node Agents/Tools/emotion-eval/run.mjs --base-url http://127.0.0.1:11434/v1 --model <chat model> `
  --embed-url http://127.0.0.1:11434/v1 --embed-model <embedding model> `
  --methods c2,c1,constrained --last-n 1,2,3 --price-in 0.05 --price-out 0.2
```

Options: `--sets basic7,custom6,goemo28`, `--langs en,ko`, `--limit N` (per set), `--temperature`, `--key-env NAME` (name of the env var that holds the chat key, default `EMO_API_KEY`), `--embed-key-env`, `--embed-query-prefix` / `--embed-doc-prefix` (the app's local e5 models prefix `query: ` / `passage: `; set the same for an e5 endpoint), `--history`, `--price-in/--price-out` (USD per 1M tokens, for `$/turn`).

Keys are read from the named environment variable at request time and are never printed, written to the report or logged. The harness refuses RisuAI/Realm hosts.

## Decision leg (OpenRouter Decisions API; needs a key)

`--methods decision` calls `POST https://openrouter.ai/api/alpha/decisions` with one `choice` question whose `criteria` are the label set (shape verified 2026-11-29 against OpenRouter's Decisions guide; answers carry `choice`, `probabilities`, `confidence`, and `usage.cost` is the exact credit charge). Default models: `microsoft/microsoft-decision-1.1` and `typesafe/jev-1.14` (both listed at $0.042 per 1M input tokens, $0 output); `--decision-models a,b` overrides.

- The key is read only from `process.env.OPENROUTER_API_KEY`, at request time; it is never printed, logged or written to the report. With the variable unset the leg refuses to run.
- Spend guard: the default is a **dry run** that prints the request count and an upper-bound cost and skips the leg. `--spend-ok` is required to send anything, and `--max-requests N` (default 400) is a hard cap on calls; a plan over the cap is skipped, and the call counter stops a run at the cap. Texts are the synthetic corpus only.
- The key is sent only to `https://openrouter.ai` or a loopback server; any other `--decision-url` is refused. Error text from a provider has the key scrubbed before it is stored.
- The dry-run plan ignores `--limit` (it over-counts, the safe direction), and its dollar figure assumes $0.042 per 1M input tokens: an estimate, not a bound. `usage.cost` is the real charge.
- The report adds `reportedUsdPerTurn` (OpenRouter's own `usage.cost`) beside the price-derived `usdPerTurn`.
- Models only accept the question key `emotion` in this harness; some models restrict key characters, which this key satisfies.

## Hardware

The report records CPU, RAM, GPU (via `nvidia-smi` when present) and Node version. Treat every latency here as a **best-case lower bound**: a desktop i9/RTX 3090 class machine on a loopback or fast network is not the maintainer's phone or a hosted endpoint under load.

## Limitations (read before citing a number)

- C2 omits the app's `logit_bias` (it needs the model's own token ids); the prompt alone is measured, so C2 here can only be less constrained than in the app.
- C1 label embeddings are computed once per label set and cached; `labelInTok` is not added to per-turn tokens (the app builds a fresh `HypaProcesser` per reply, so its real per-turn cost may include them).
- The app's local embedding models (default `multiE5Small`, transformers.js) are not run here; C1 uses whatever `/embeddings` endpoint you give it, so name that model next to the result.
- C2 also differs from the app in: label shuffle seeded per item (the app uses `Math.random`), no `emotionPrompt2` override, and none of the app's request path (model settings, sampling, MCP tools, fallback models, aux slot). A non-JSON constrained reply is parsed like C2 but without the `neutral` fallback, so garbage is not scored as neutral.
- `$/turn` applies one price to every call; C1 embedding tokens are priced at `--price-in`, so run C1 with the embedding price. Output tokens a provider does not report count as 0 without a flag.
- The corpus is hand-written and short; clean cues are far easier than real roleplay prose. Compare methods against each other, not against production accuracy.
- `selftest.mjs` runs against `mock-server.mjs`, which looks up the harness's own cue sentences. Its numbers prove plumbing only.
