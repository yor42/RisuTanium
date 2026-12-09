[REJECT]

# Gate 1 round 1: #1632 (T8 of #1619) ChroMemory used-store release after idle

Reviewer: opus-reviewer (fresh, independent; not the designer). Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8` at 2afae710e; only untracked `Agents/stages/1632/` present (`git status --short`). Plan reviewed: `Agents/stages/1632/PLAN.md` (v1 plus the 2026-12-09 rulings N = 10 min, Q2 = release).
Changed critical contract: the persisted-vector write lifecycle. That covers the order of the release persist against dispose, removal of the key from `denseStores`, and the next read or write of the same chat.

## Summary

The core release design is sound on F-1a through F-1e. The persist is awaited on the shared chain. The key is deleted and the store disposed in one synchronous block, and only after `written` or `nothing-to-write`. A deferred (gated or not-loaded) result is reported as `not-persisted` and is still remembered. Cancellation uses epoch, holds, map identity, disposed and writeCount. The N-1 branch mapping matches source.

Three SUBSTANTIVE defects block the plan:
- S1 (blocks-merge): stage 3 `enforceCap()` runs after every cancel and has no back-off. An evicted store whose release returns `not-persisted` is restarted at once, with no bound. For a store whose load has not finished (`not-loaded`), each round settles in microtasks alone, so the page can freeze, the pending load never completes, and the loop never ends. This breaks "retry after gated/failed persist is bounded".
- S2: the arm and re-arm rule releases at about 2N, not N. The indexer always writes after the send's `endUse` arms the timer. Most acceptance rows ("advance N" after an indexer write) and device row step 1 contradict the designed mechanism, so they would fail against a correct implementation.
- S3: the mutant-kill table names tests that do not kill M17b or M24. F-1a's most common return path, coming back to the chat after sending elsewhere (a new slot through `denseStoreFor`), has no idle-release test.

## Findings

### S1 SUBSTANTIVE (blocks-merge: softlock or unbounded retry; plan-level, Approach stage 2 "After a cancel, also call enforceCap()" and stage 3)
- The plan: after a cancel, call `enforceCap()` (PLAN.md:65). `enforceCap()` counts stores whose release is not in flight and, while that count is above `DENSE_CHAT_CAP`, starts `startRelease` for the oldest key that is neither held nor requested, "with no idle wait" (PLAN.md:73). It also returns to the cap "on the next denseStoreFor/cancel, which calls enforceCap() again" (PLAN.md:74).
- `DENSE_CHAT_CAP = 2` (`dense.ts:23`).
- Scenario: three chats are mapped. The evicted oldest key `a` is released, and its outcome is `not-persisted`. The cancel clears `releasing` and calls `enforceCap()`. The count of not-in-flight stores is 3, which is above 2. `a` is still the oldest and unheld, so `startRelease(a)` runs again. The same outcome follows, then another cancel and another `enforceCap()`, and so on with no limit.
- `not-loaded` case: a prefetched store's load is still in flight, which is likely when someone switches chats quickly on a slow phone. `DenseStore.loaded` is set false at `shadow.ts:169` and only `loadVectors`' finally sets it true (`vectorPersist.ts:634`). `runPersist` returns at `vectorPersist.ts:534` before any await. `enqueue`'s `chain.then(async ...)` and its remember step (`vectorPersist.ts:445-457`) run in microtasks only, and so does the continuation of `persistWithOutcome` in `startRelease`. The loop never yields a macrotask, so the store read that would set `loaded` never completes, and the WebView hangs. (REASONING from source; no implementation exists to execute.)
- `gated` case (hidden page, or `holdVectorPersist` during .rtb export or restore): each round also awaits `vectorsWanted()` (`vectorPersist.ts:420-436`). At best this is a hot loop that burns CPU until the gate opens; it may also be microtask-only.
- `failed` case: each round repeats a failing list, read and write at full speed.
- Required: an eviction release that returns `not-persisted` must retry only on a bounded schedule. Options:
  - the key's own re-armed timer, or a short back-off timer;
  - `enforceCap()` skipping keys whose last attempt was `not-persisted` until their retry fires;
  - `not-loaded` waiting on `store.ready`.
  Remove the unconditional `enforceCap()` after a cancel, or make it skip keys whose last attempt failed. Add a test: with three chats and an evicted store whose load is held (deferred read) or whose page is hidden, assert that persist attempts stay bounded (for example, a count of `runPersist` or chain ops over `advanceTimersByTimeAsync(0)` plus some microtask flushes), and that the release completes after the gate opens or the load ends. Add a mutant: restore the immediate restart; that test must fail.

### S2 SUBSTANTIVE (fix-in-this-PR; a failed acceptance row; plan-level, stage 2 "Timer fire" plus Acceptance scenarios, Required tests, Device row)
- The mechanism: `endUse` arms N and records `armedWrites` (PLAN.md:54). At fire, if `writeCount !== armedWrites`, it "re-arm[s] N" from the time of the fire (PLAN.md:57).
- The source order: `runChroMemorySafely` calls `scheduleDense` after `runChroMemoryCore` returns (`shadow.ts:689-723`), and `endUse` sits in the core's finally. The indexer embeds only after `DENSE_IDLE_MS` (12 s) of quiet (`denseIndexer.ts:169`, `dense.ts:13`) and then calls `set` (`denseIndexer.ts:195`). So any send that leaves units to embed (in practice, every send that pushes new messages into D0) has a `set` after the arm. The first fire at N then always re-arms, and the release happens at about 2N (20 min), not the ruled N = 10 min (MC-9860).
- This contradicts the plan's own text. PLAN.md:181 says a store "is released only N after its last batch", which implies about N for a short indexing run.
- The tests as written fail against the designed mechanism. The fixture's `idle()` advances `DENSE_IDLE_MS + 2000` (`vectorPersistLifecycle.test.ts:80-83`), and `residentWithUnpersisted()` step 3 does send, then `idle()`, so the indexer's `set` of unit 7 lands after the arm.
  - A10b, A10c, A10d, A10f, A10g, A10h(i) and A10i then "advance N" and expect a release to start or finish. Under the mechanism the timer only re-arms at that point.
  - A10f(i) cannot even produce the "remembered op writes g=2" step, because no release persist was ever enqueued.
  - A10(iii): the first send's fresh store is embedded by the indexer after `endUse`, so "advance N: disposed" fails.
  - Device row step 1 ("idle for N+1 min", PSS drop) would show no drop.
- Required:
  - Measure idle from the later of the last use and the last vector write. For example, `DenseStore` records `lastWriteAt` (`Date.now()` in `set`, which the fixture fakes), and a fire re-arms for `lastWriteAt + N - now`. Alternatively, re-arm when the indexer drops its job.
  - Restate every "advance N" so it is measured from the last indexer write, or add an explicit step for that.
  - Keep A10h(ii) as the M23 kill.
  - State in the plan the worst-case release time: about N after the last batch.

### S3 SUBSTANTIVE (fix-in-this-PR; test coverage of a mandated F-1 scenario and false mutant-kill claims; plan-level, Required tests and Mutants)
- M17b ("denseStoreFor builds a new store for a key whose release is in flight") is said to be killed by A10b and A10e(e1).
  - Both send in the same slot. `shadowOver` reuses the slot when `s.index.chatKey === input.chatKey` (`shadow.ts:489-497`), and `fuseWithDense` does `s.dense ??= denseStoreFor(...)` (`shadow.ts:428`). So `denseStoreFor` is never called while the release is in flight, and M17b survives both tests.
  - Only E1 and E2 (chat switch through b and c) reach it, and only if stage 3 is folded.
  - The common F-1a path, an idle release in flight when the user comes back after sending in another chat, which gives a new slot and so `denseStoreFor`, has no test.
  - Required: add an A10b variant (and an A10e(e1) variant) that sends to another chat before the held release, then returns to the original chat. Name it as the M17b kill, whether or not stage 3 is folded.
- M24 (the adapter remembers `conflict`) is said to be killed by `vectorPersist.test.ts:481` and `:711`. It is not.
  - `:481` reaches the generation return (`vectorPersist.ts:555`) through `persist()` = `requestPersist` + `flushVectorPersist` (`vectorPersist.test.ts:108-111`). It never drains `remembered`, so a remembered conflict op is never re-run, and the assertions (no writes, head g=9) still hold.
  - `:711` covers only the gated path.
  - Required: a test that after a conflict triggers a drain (visibility hidden then visible, or hold and release) and asserts no further list or read or write. Or name a different test that really fails under M24.
- Smaller over-claim, for the same revision: M20 is said to fail A10e(e1). Under M20 the cancelled store stays in the same slot and persists g=3, so A10e(e1) likely passes. A10d and A10b do kill M20, so drop A10e(e1) from M20's list or explain why it fails.

### E1 EDITORIAL (known-limitation or precision; stage 2)
- `startRelease`'s continuation sets `releasing = false`, may "arm N" and calls `enforceCap()` through the key's residency record. After `discardChroMemoryIndex` deletes the record (PLAN.md:68) and a new send creates a new record for the same key, the old continuation can touch the new record:
  - clear its `releasing` while its own release is in flight;
  - arm a second timer.
- State that the continuation binds to the record object it started with (`residency.get(key) === rec`), that every arm clears any existing timer first and records `armedWrites` (or `lastWriteAt`, see S2), and that a timer fire or cancel for a key with no store in `denseStores` deletes the record rather than arming.
- Also state that `startRelease` creates a record when none exists (an evicted prefetch-only store never ran `beginUse`), so the epoch check is meaningful.
- Records are created for lexical sends with no store too. Delete them in `endUse` when the key has no store, or say that they are bounded.

### E2 EDITORIAL (wording)
- Line 1 says "OPEN PRODUCT QUESTIONS", and the Summary (PLAN.md:13), O9 ("per Q2's answer") and Open items still treat Q1 and Q2 as open. Fold the 2026-12-09 rulings (MC-9860, MC-9861) into the Summary, stage 4 (`DENSE_RELEASE_IDLE_MS = 600_000`) and O9 (both `not-wanted` and `unwritable` give `nothing-to-write`, and the store is released).
- The Q2 list should also name the transparent cases this ruling covers:
  - `getAppStore()` rejecting: a gate skip at `vectorPersist.ts:441`, kept for the page's life (`appStore.ts:95-110`), so "never in this page" is accurate;
  - `packChunks` dropping one oversize row while other rows fit (`vectorPersist.ts:376-380`): the outcome is still `written`, and the release then drops that row;
  - rows of a second dimension filtered at `vectorPersist.ts:543`, which can make line 564 report `clean`.

## Scenario checks (F-1a..F-1e) against source

- F-1a (send during release): CLOSED in design.
  - The key stays mapped, so `denseStoreFor` reuses the store (`shadow.ts:183-185`). `prefetchChroMemoryVectors` returns early on `denseStores.has` (`shadow.ts:222`).
  - `beginUse` changes the epoch. The completion check cancels on epoch or holds, and also on writes.
  - Test coverage of the new-slot path is missing (S3).
- F-1b (send after release): CLOSED in design.
  - The head is written before `delete` and `dispose`, and the fresh store's `loadVectors` reads it directly (`vectorPersist.ts:616-626`).
  - Clearing `slot.dense` is needed and is planned (`shadow.ts:428,433-436`).
  - Later ops of the old store with `given === null` are no-ops on a disposed store (`vectorPersist.ts:533`). After stage 3, no shadow caller passes `given` rows except `releaseChroMemoryPrefetch` (`shadow.ts:239`), and P9 (prefetch-only stores have no seq-0 rows) holds: `importLoaded` sets `seq` from disk (`dense.ts:203`), and the `loadVectors` follow-up persist returns at `vectorPersist.ts:540` before the reset at 556.
- F-1c (ordering): CLOSED.
  - Outcome `written` only at `vectorPersist.ts:594`, after the head write at 579.
  - Deferred (534, 537) maps to `not-persisted` and is still remembered.
  - A throw maps to `failed`.
  - The plan keeps one op per call on the shared `chain`, so earlier ops of the same seg finish first.
- F-1d (kill): stated limitation. A10g is classed as a diagnostic, which is correct. Chunks are written before the head (`vectorPersist.ts:569-579`), and `head-moved` (576) leaves orphan chunks that are not referenced. The timing step needs S2's fix.
- F-1e (generation check at `vectorPersist.ts:555`): CLOSED for idle release and for folded eviction, because no second store for the key exists while an older op is queued.
  - E2's trace on main is consistent with source: the evicted snapshot op is held; the fresh store loads g=1 directly (load is not on the chain); the snapshot op writes g=2; every later persist of the fresh store returns at 555. The expected `expected 2 to be 3` is plausible.
  - E1's `expected 29 to be 30` is also plausible: `residentWithUnpersisted` keeps raws, so keys are unchanged and `set` replaces the entry at the same key (`dense.ts:147-155`); the loaded unit 7 entry's text hash no longer matches, so `ranking.valid` is 29 (`shadow.ts:459`, `dense.ts:135-145`).
  - Both remain DESIGNED, NOT DEMONSTRATED. The plan correctly makes demonstrating them red on 2afae710e a precondition for stage 3.

## N-1 outcome mapping (runPersist branches, `vectorPersist.ts:530-595`)

All 15 branches were checked and all are listed in PLAN.md:30-41: 532, 533, 534, 536, 537, 540, 542, 553, 555, 564, 575, 576, 594, plus a throw, which includes `chunk numbers exhausted` at 570 and the `appVer` import at 578.

The mapping is correct. Cleanup errors after the head write are swallowed and still give `written` (584-593), which is correct. The adapter `ok = kind !== 'deferred'` preserves `enqueue`'s remember rule (445-457), but the M24 proof is missing (S3).

## Other brief items

- Existing `requestPersist` callers are unchanged. The non-test callers are `denseIndexer.ts:196,206`, `shadow.ts:199` (replaced in stage 3), `shadow.ts:239` and `vectorPersist.ts:635`. Grep over `src`, 15 hits, COMPLETE.
- Timer while a send holds: covered by the clear in `beginUse`, the holds check at fire and the holds or epoch check at completion. `scheduleDense` runs after `endUse` (`shadow.ts:723`), but no release can complete in that window: a fresh release needs a timer fire, and an in-flight release sees the epoch change.
- Retry after a gated or failed idle release: bounded (one attempt per N) and it happens, through the cancel re-arm. Eviction is not bounded (S1).
- Fixtures: real `DenseStore`, real indexer, real writer and real `loadVectors` into `createMemoryByteStore`, plus deferred-write wrappers. No hand-built bytes except O8's newer-version head, which follows the existing convention (`vectorLifecycleHooks.test.ts:95`). MC-329 is satisfied.
- No persisted format, key or commit-order change. I-1 and I-6 hold.
- Production callers (P3) were confirmed by grep: `index.svelte.ts:2530`, `DefaultChatScreen.svelte:152-153`, and the discard callers `index-tab.svelte:50` and `commandShortcuts.ts:238`.

## Simpler path (advisory, MC-777)

S1 and S2 come from layering a second scheduler (`enforceCap` with immediate restarts) and a write-count proxy for idleness on top of the timer. One per-key rule removes both failure classes:
- Each used or evicted key has a single "release due at" time: `max(lastUse, lastWrite) + N`, or `now` for an over-cap eviction. The due time moves forward on every use and every write.
- A `not-persisted` result pushes it out by N (or by a short eviction back-off).
- `enforceCap` only marks keys as due.

No rewrite is needed. This is a small simplification inside the planned stage 2 and stage 3.

## Rebuttals from the previous round

None (round 1).

## Evidence

- Everything above is REASONING from source reads; no tests were executed, because there is no implementation, and the plan's tests are DESIGNED, NOT DEMONSTRATED.
- Files read at 2afae710e:
  - `shadow.ts` 1-205, 207-245, 373-469, 471-797;
  - `vectorPersist.ts` 370-718;
  - `dense.ts` 95-243, plus a grep for the constants;
  - `denseIndexer.ts` 140-229;
  - `appStore.ts` 60-118;
  - `tests/vectorPersistLifecycle.test.ts` 1-130 and 270-304;
  - `tests/vectorPersist.test.ts` 80-114, 470-494 and 700-724;
  - `Agents/stages/1619/PLAN.md` (I-8, A10..A10g, the fixture paragraph, the mutant line, R-10, the T8 scope item), `STAGE_HANDOFF.md:51-56` and `Agents/mc/1619.md` (MC-9723).
- Commands:
  - `git -C <worktree> log -1` gave 2afae710e;
  - `git status --short` showed only `?? Agents/stages/1632/`;
  - Grep for `requestPersist(` over `src` (15 hits);
  - Grep for the shadow export callers outside tests (10 hits).

## Artifacts

This file only (`C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/gate1-r1.md`). No repository writes, no scratch code.
