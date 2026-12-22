# Vector cache cap #2539 rulings (2026-12-22)

Source: maintainer AskUserQuestion answers in the vcap ticket session, 2026-12-22. MC block 14960..14964 (14963..14964 unused).

### MC-14960 — The shared vector cache gets a 512 MiB soft cap, oldest evicted at boot, 2026-12-22

Kind: product ruling

- Tag: hypa-vector-cache, persisted-gc. Question: what size for the soft cap on HYPA_VECTOR_STORE (maintainer ruling of 2026-12-22 fixed soft cap, oldest first, number open)?
- Ruling (maintainer, "512 MiB"): the estimated size of the store is held at or under 512 MiB. Eviction runs in the background at boot on a writable page, never on the write path; exceeding the cap never fails a write and never refuses a provider (MC-14640). Evicted vectors are embedded again on next use. The size is an estimate of the stored entries, not the on-disk size.
- Applies at: src/ts/process/memory/hypaVectorCache.ts, src/ts/bootstrap.ts.

### MC-14961 — "Oldest" means least recently used, 2026-12-22

Kind: product ruling

- Tag: hypa-vector-cache. Question: oldest write, or least recently used?
- Ruling (maintainer, "Least recently used"): a cache hit refreshes the entry's age, at most once per key per page session, in the device-local age index only. The stored vector is never rewritten.
- Applies at: hypaVectorCache.ts.

### MC-14962 — The cap covers every entry, including values this build cannot interpret, 2026-12-22

Kind: product ruling

- Tag: hypa-vector-cache. Question: do entries of an unknown shape count toward the cap and age out?
- Ruling (maintainer, "Yes, cap applies to everything"): every entry counts and is evicted by age as a whole key; the sweep never rewrites a value. The `.rtb` side.hypa-vector section and the stored key/value format are unchanged.
- Applies at: hypaVectorCache.ts.
