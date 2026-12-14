### MC-11790 — #2032: the two boot requests are the Dynamic Model Registry's, on by default; the finding is recorded, no change made, 2026-12-14

- Tag: ticket-session finding (not a maintainer decision). Date: 2026-12-14. Related: `Agents/Findings-2026-12-14-boot-requests.md`, `Agents/Findings-2026-12-14-pcbatch.md` O1, MC-280 items 8 and 9, MC-1437, MC-10791, #2032.

**Finding.** An empty profile requests `https://openrouter.ai/api/v1/models` and the LiteLLM price list at boot because `dynamicModelRegistry` defaults to true and the model data service refreshes any source with no saved copy (`modellist.ts:809-811` to `modelDataStore.ts:40` to `modelDataService.svelte.ts:396-399`). All platforms run the path. The requests carry no key and no app-added data. Blocking them breaks nothing hard (context hints, usage prices and dataset-added models are missing; a failed refresh retries every boot). Whether they should wait is the maintainer's decision; the options are in the findings (A leave, B default off, C off until first-run provider choice, D per-source gate).

### MC-11791 — #2032: the model-data downloads stay off on a fresh profile until the first-run provider choice, 2026-12-14

- Tag: maintainer decision (AskUserQuestion in the #2032 ticket session). Date: 2026-12-14. Related: MC-11790, MC-280, #2032.

**Ruling.** Option C of the findings: `dynamicModelRegistry` defaults off for a new profile, and choosing a provider in the first-run flow turns it on. Implementation is a separate Tier 1 ticket, not done in this PR.
