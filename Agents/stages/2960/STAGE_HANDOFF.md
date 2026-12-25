# #2960 Playground embedding page: stage handoff (single stage)

PR #2977, branch `claude/pgembed`, Tier 1. The ticket has no next stage.

## Design choices of the ticket session (not maintainer statements)

- The page's URL, request model and key live in memory only and are gone when the page closes. No new stored field.
- The custom key field works like the page's OpenAI key field: it starts empty and masked, and a blank field runs with the saved key.
- `HypaProcesser` takes an optional third argument, `CustomEmbeddingTrial` (request model and key for one processor). It is copied at construction. Without it every caller reads the memory settings as before.
- A custom-service run with a trial neither reads nor writes the saved vector cache. That cache is keyed by text and model name, not by server.
- A key of 8 or more characters supplied for one run is registered for masking in the request log, because the log finds only stored keys by itself. This also covers the page's OpenAI key field, which had the same gap before this ticket.

## Changed files

`PlaygroundEmbedding.svelte`, `hypamemory.ts`, their tests, `globalApi.requestLogRedact.svelte.test.ts`, the note key in 8 locale files, two wiki rows (`Playground.md`, `API-Keys-from-Environment-Variables.md`), `Agents/mc/pgembed.md` (MC-16610, which replaces a part of MC-207).

## Test results

The PR body of #2977 holds the results: CI on the final commit, the mutant run and both Gate 2 rounds.

## Known limitations

- While a key is saved for the custom service, the page cannot send a request without a key.
- A typed key of 8 to 15 characters is masked wherever that text appears in the request log until the page reloads.
