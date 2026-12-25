### MC-16610 — Playground embedding page (#2960), 2026-12-25: trying a model or key there leaves the memory settings alone

Kind: product ruling

- Tag: maintainer ruling, recorded from issue #2960, which was filed on the maintainer's word on 2026-12-25. No new question was asked in the ticket session. Date: 2026-12-25. Sweep ref: none.
- Decided: trying a model or key on the Playground's embedding page leaves the long-term memory settings as they were. The page starts with the current memory settings filled in, and the note that said the fields are shared is removed in all languages.
- This replaces the part of `MC-207` item 1 that kept the custom key and the request model shared with memory and labelled as such. The rest of `MC-207` stands.
- Related: `MC-207`, `MC-2265`.

### MC-16611 — Playground embedding page (#2960), 2026-12-25: page-local values, a blank key uses the saved one, and trials stay out of the vector cache

Kind: scope cut

- Tag: design choice of the ticket session, not a maintainer statement. Date: 2026-12-25. Sweep ref: none.
- Chosen: the page's values are held in memory only and are gone when the page closes, so there is no new stored field. The custom key field works like the page's OpenAI key field: it starts empty and masked, and a blank field runs with the saved key.
- Chosen: a custom-service run from the page neither reads nor writes the saved vector cache. That cache is keyed by text and model name, not by server, so a trial of another server under the same model name could otherwise supply vectors to long-term memory.
- Deferred part: the page cannot send a request without a key while a key is saved for the custom service. No follow-up issue is filed; reopen when someone asks for it.
- Related: `MC-16610`.
