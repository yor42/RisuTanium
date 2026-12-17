# MC entries for #2201 (block 12870-12879)

### MC-12870 — #2201, 2026-12-18: the llama.cpp preset stores the full chat URL; the model list is read beside it

- Tag: decisions (maintainer chose option (a) via AskUserQuestion). Date: 2026-12-18. Related: `#2201`, `#2168`, MC-12750.

**What the maintainer chose.** The preset prefills `http://127.0.0.1:8080/v1/chat/completions`. Test and Fetch models derive the list URL by dropping a trailing `/chat/completions` (`modelsBase` in `connectionTest.ts`). The request builder is untouched: a custom model still posts chat to its connection URL exactly as typed, so a `.bin` connection from upstream behaves as before and no persisted format changes.

**Not chosen.** (c) appending `/chat/completions` to a `/v1` URL in the builder (changes requests of existing connections whose URL ends in `/v1`), (b) a preset marker (needs a persisted field). Known gap: a hand-typed `.../v1` base still posts to `/v1`, as before.

**Side effect.** Test and Fetch models on an existing connection whose URL is a full `.../chat/completions` path now read `<base>/models` instead of `.../chat/completions/models` (which no server serves).
