# MC entries, #2364 (claude/flakes2)

## MC-13820 (2026-12-20)
Three shard-load test flakes fixed in tests only, each by the deterministic event rather than a tick count or retry; no assertion weakened. Causes rest on mechanism, not reproduction (shard load is needed): T4-G1 compared two exports that each stamp `Date.now()` seconds into the card JSON and the zip, so a clock boundary between the runs broke byte equality (clock now pinned, as T-B6 already did); T18 waited 200 microtask/fake-1ms ticks for a request that sits behind real store I/O (now `vi.waitFor`, which polls on real time and steps the fake clock); toolGrantsV2 revoke tests leave an unawaited debounced audit write that lands in the next test's store (T44 G asserts `store.writes` empty), now flushed in `afterEach`.
