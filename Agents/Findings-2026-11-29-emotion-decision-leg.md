# Emotion classifier: decision-model leg results (#976)

Date: 2026-11-29. Source: the maintainer's own run of `Agents/Tools/emotion-eval/run.mjs --methods decision --spend-ok` on their PC, report `emotion-eval-1795913844804.json` (read by this session; the API key was never visible to it). Harness on `origin/main` at the #984 merge. Companion to `Agents/Findings-2026-11-29-emotion-classifier-eval.md`. No application code changed; **Stage 2 (a new `emotionProcesser` value, a persisted-format change) is not decided here; the maintainer decides after reading this.**

## Hardware (best-case lower bound)

13th Gen Intel i9-13900KF (32 logical cores), 63.8 GiB RAM, NVIDIA GeForce RTX 3090 24 GiB, Windows 10.0.26300, Node v24.19.0. The calls go over the internet to OpenRouter, so latency is dominated by the network round trip and the hosted provider; it is a lower bound for a phone, not a typical value.

## What was measured

190 synthetic, hand-labelled items (`dataset.mjs`, seed 1337); no real chat, card or user text. Three label sets: `basic7` (7 labels, 98 items, en/ko/ja/es/fr/de/zh), `custom6` (outfit/action labels, 36 items, en/ko/ja), `goemo28` (28 labels, 56 items, en). Half the items are `clean` (a neutral lead sentence, then the cue); half are `shift` (a cue of a different label first, then the target cue). Gold is the emotion of the last cue. Method: the last 2 sentences are sent to OpenRouter's Decisions API as one `choice` question whose options are the label set. 380 requests, 0 errors, 0 refusals or no-picks in the report. D1 = `microsoft/microsoft-decision-1.1`, J = `typesafe/jev-1.14`.

## Results (method `decision[...]-last2`)

| set | model | n | acc | clean | shift | p50 ms | p95 ms | in tok | out tok |
|---|---|---|---|---|---|---|---|---|---|
| basic7 | D1 | 98 | 0.918 | 1 | 0.837 | 610 | 698 | 185.1 | 1 |
| basic7 | J | 98 | 0.918 | 1 | 0.837 | 363 | 402 | 500.3 | 71.8 |
| custom6 | D1 | 36 | 1 | 1 | 1 | 611 | 699 | 175.8 | 1 |
| custom6 | J | 36 | 1 | 1 | 1 | 360 | 373 | 487.9 | 70.7 |
| goemo28 | D1 | 56 | 0.964 | 1 | 0.929 | 626 | 656 | 579.9 | 1 |
| goemo28 | J | 56 | 0.964 | 1 | 0.929 | 362 | 424 | 1056.2 | 253.4 |

Per language (basic7, 14 items each): both models en/ko/ja/fr/de/zh 0.929 (1 miss each), es 0.857 (2 misses). custom6 is 1.0 in every language for both. goemo28 (en only): 2 misses of 56 for each model.

Misses are all `shift` items; `clean` is 1.0 for every set and model. Totals: basic7 8 of 98, custom6 0 of 36, goemo28 2 of 56, the same for both models.

## Do D1 and J really miss the same items?

Checked against the report: the two models agree on every count (per set, per kind, per language), but **the report holds only aggregates, so the actual missed item ids cannot be listed from it and "same items" is unproven**. What does rule out a shared artefact: the models report different token counts (D1 185 in/1 out vs J 500 in/72 out on basic7), different latencies, and different charged costs, so the requests were not cached copies of each other, and the harness issues each model's calls independently.

A likely common cause, checked deterministically on the dataset (not on the model outputs): with `last2`, a `shift` item whose target cue is a single sentence puts the earlier, different-label cue inside the 2-sentence window. That is 32 of 49 basic7 shift items, 15 of 18 custom6, 16 of 28 goemo28. Both models resolve most of those correctly (8 of 32 missed in basic7, 0 of 15 in custom6, 2 of 16 in goemo28), so the dataset is ambiguous by construction in those cases and the two models may well share the hardest ones. This is a hypothesis, not a result.

To settle it, the harness now writes a per-item `items` list (id, gold, predicted; no text) into each result. A re-run of the decision leg (about 380 requests, estimated under $0.01) will give the per-model misclassified items; the numbers above need no change.

## Cost per turn

OpenRouter lists both models at $0.042 per 1M input tokens and $0 output. Computed here as `in tok x 0.042 / 1e6` (the report's `usdPerTurn` column was empty because no `--price-in` was passed):

| set | D1 $/turn | J $/turn | D1 per 1000 turns | J per 1000 turns |
|---|---|---|---|---|
| basic7 | 0.00000777 | 0.00002101 | $0.0078 | $0.021 |
| custom6 | 0.00000738 | 0.00002049 | $0.0074 | $0.020 |
| goemo28 | 0.00002436 | 0.00004436 | $0.024 | $0.044 |

These equal the report's `reportedUsdPerTurn` (OpenRouter's own `usage.cost`), so the computed and charged figures agree. The input token count includes the question text and one description per label, so it grows with the label set (28 labels roughly triples D1's input). J's reported input is about 2.7 times D1's for the same text.

## Comparison with the earlier methods

None. **C2 (submodel), C1 (embedding) and the constrained call have not been run on real models**: this PC has no local LLM server and no endpoint was supplied (see the companion findings file). The table above therefore stands alone; there is no measured accuracy, latency or cost for the current paths to compare against. Do not read 0.918 as better or worse than the current classifiers.

## Not verified

- Real chat text: the corpus is short, hand-written and clean; real roleplay replies are longer, mixed and noisier, so absolute accuracy here is optimistic.
- Korean in depth: ko is only 14 basic7 items (1 miss for each model) and 12 custom6 items (0 misses); too few to say more.
- Streaming interplay: the app classifies after the reply finishes; whether a hosted call fits the streaming and abort paths was not tested.
- Provider data retention and privacy for sending reply text to a hosted decision model: not checked.
- Provider availability and quota, the Decisions API's `alpha` status, and price stability.
- Using it from the app needs a per-slot OpenRouter model id and a dedicated decisions call (the app has a single global OpenRouter model id, and the Decisions endpoint is not chat completions); a new `emotionProcesser` value is a persisted-format change (Stage 2, not decided).

#976 stays open.
