### MC-14810 — getModules memo follows row identity, id and namespace; #2539 split out, 2026-12-22

Kind: scope cut

- Tag: modules, plugins. Question: how does the `getModules` memo notice an in-place namespace or id edit (#2537)? Ruling (maintainer-delegated, tier 1, no product trade-off): the memo also compares every database row's object, id and namespace against a snapshot, so an in-place edit, a swapped row and a shrunk list all miss, while an untouched list still returns the same array.
- Deferred part: the shared vector-cache cap (#2539) is not built here. It changes the persisted `HYPA_VECTOR_STORE` and needs an eviction ruling, so it gets its own session; it shares no file or contract with this ticket (MC-14550).
- Applies at: `getModules` in `modules.ts`.
