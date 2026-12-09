STATUS: GATE 1 PASSED (round 5 [EDITORIAL], gate1-r5.md; rounds 1-4 [REJECT], advisor consulted before v4). E1 and E2 red on main confirmed independently in round 5.

# #1632 (T8 of #1619) ChroMemory used-store release after idle: designer plan v5

Base: worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8`, origin/main 2afae710e (read only). Changed critical contracts: durability-commit-order and persisted-read-write-gc, i.e. the order of the release persist against dispose, removal of the key from `denseStores`, and the next read or write of the same chat. [v5] Every test below is DESIGNED. The steps of every row that can run on main were executed in designer scratch, and so was every fixture helper (Executed premises). E1 and E2 failed there on 2afae710e with their intended messages; that is the designer's run, so an independent check still has to confirm it (Open items). This file is complete on its own; it does not rely on any earlier plan text. Paths without a directory are under `src/ts/process/memory/chroMemory/`.

## Revision v5 delta [v5]

v5 is v4 (`%TEMP%/risu-b715/1632/PLAN-v4.md`, kept separately) with the changes below. They answer Gate 1 round 4 (`gate1-r4.md`), which rejected v4 for test-fixture facts found by execution; the mechanism, C5 and the A10m chat-token deviation were accepted there and are unchanged. Every changed passage carries "[v5]" in the body. Sections not listed are unchanged from v4.

| # | Section | Change | Answers |
|---|---|---|---|
| 1 | Header paragraph | demonstration status of the tests | r4 process change |
| 2 | Summary, stage 3 bullet | E1/E2 red on main in designer scratch | r4 S2 consequence |
| 3 | Stage 3 precondition | same | r4 S2 |
| 4 | Fixture helpers | new fixture rule F-SW (an edit with unchanged `raws` reaches the index only through a fresh slot index); `SWITCH`, `editedUnits()`; `send` passes `countBlock` only when given; `deferredStore` `held()` semantics; `residentWithUnpersisted` rewritten with a `SWITCH` send and premise assertions; reference implementation | r4 S1, S2 Required 1-3 |
| 5 | Required tests | A10b-switch (embedder named), A10e, A10e-switch, A10h (reload named), A10j and A10l (main behaviour noted), A10m (`SWITCH` send and premises), E1 (status), E2 (`SWITCH` send and premises), C2 (class corrected: its new spy assertion fails on main), C3 and C5 (edited files executed on main); demonstration rule extended with the helper pre-check; X-ids in the fixture column | r4 S1, S2 Required 2-4 |
| 6 | Executed premises (new) | file, command and output for every helper and every main-runnable row step | r4 process change, brief task 2 |
| 7 | Existing-test sweep, completeness line | UI-suite wording | r4 E1 |
| 8 | Residency dependents, `denseIndexer.ts:206` row | "by reasoning (M22)" | r4 E2 |
| 9 | Mutants | M13 also killed by C2; M33 note | r4 S1 consequence |
| 10 | Premises | P18, P19 added | - |
| 11 | Open items | pre-check extended (helpers first; a failing helper returns to the designer) | r4 S2 Required 4 |
| 12 | Finding dispositions | round 4 table | - |

Artifacts of v5 (all outside the repository, under `C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/v5scratch/`): `vitest.v5.config.mts`, `v5release.test.ts`, `v5evict.test.ts`, `v5outcome.test.ts`, `make-copies.cjs` and the copies it writes (`c5copy.test.ts`, `hicontrol.test.ts`, `c3copy.test.ts`), `plan-v5.spec.txt` with `make-plan.cjs` (they build this file from v4), and the run logs `release-run1.txt`, `evict-run1.txt`, `outcome-run1.txt`, `copies-run1.txt`, `copies-run2.txt`, `all-run-verbose.txt`. No repository file was written; the worktree status was the same before and after the runs (Executed premises, X-WT).

## Revision v4 delta [v4]

v4 is v3 (`%TEMP%/risu-b715/1632/PLAN-v3.md`, kept separately) with the changes below, written under the senior advisor's direction (`advisor-1.md`) after three substantive Gate 1 rejects. The mechanism is unchanged: an idle release wins over an unfinished indexer job and ends it; no job acts as a hold. Every section not listed here is byte-identical to v3 apart from the heading of this file.

| # | Section | Change | Answers |
|---|---|---|---|
| 1 | Summary | one bullet added (a release ends unfinished indexing) | r3 S1 |
| 2 | Stage 2, `beginUse`/`endUse` | `beginUse` returns its record; `endUse(key, rec)` never throws and arms only the current record; both synchronous (no await added to the core) | r3 E1 |
| 3 | Expected files | `tests/hybridIndexer.test.ts` added (C5); "No other file" restated | r3 S1 Required 1 |
| 4 | Acceptance scenarios | A10m and C5 added; C1 points at the sweep | r3 S1 |
| 5 | Required tests | A10i (`tS1` defined), A10j (ii) wording, new A10m, C1 replaced, new C5; demonstration rule covers C5 | r3 S1, E2 |
| 6 | Existing-test sweep (new section) | per-test table replacing C1's blanket claim | r3 S1 Required 3 |
| 7 | Residency dependents (new section) | one row per reader of store residency and its effect after a release | advisor edit 5 |
| 8 | Mutants to kill | M33 (A10m, A10k) and M34 (existing lifecycle guard) added | advisor edit 2, r3 E1 |
| 9 | Risks and trade-offs | the v3 line on "a batch embedded after the release" replaced by the four unfinished-indexing cases and the no-loss statement; one line on the missing prefetch after a release while the chat stays open | r3 S1 Required 2 |
| 10 | Premises | P14-P17 added | - |
| 11 | Open items | C5 pre-check and its failure route added | advisor NEXT INVESTIGATION |
| 12 | Finding dispositions (new section) | r3 S1, E1, E2 | - |

Round 4 scope suggested by the advisor: the delta above plus r3 Required 1 to 3, seeded with r3's accepted checks.

## Summary

- A send holds its chat key for the whole `runChroMemoryCore`. Each mapped key has one due time: max(end of the last send's memory step, the store's last vector write) + N, N = 10 min (MC-9860), and not earlier than `retryAt`. One timer per key; a fire before the due time re-arms for the remainder only.
- At the fire, a store with no unpersisted rows is released at once. Otherwise the release awaits `persistWithOutcome(store)` on the shared persist chain. It releases only on `written` or `nothing-to-write`, and only if no use and no write happened meanwhile, in one synchronous block (key removal, `slot.dense` clear, dispose).
- Every `not-persisted` outcome (gated, not-loaded, conflict, failed) keeps the store resident and sets `retryAt` (N when idle, 30 s when evicting). Outcomes that can never write in this page are `nothing-to-write` and release (MC-9861).
- N-1: `runPersist` returns a detailed result. `requestPersist` keeps its signature and its remember rule.
- LRU eviction only marks the oldest key due now; the same timer and release run it (shared cause, MC-091). This stage is conditional on reproducer E1 or E2 failing on 2afae710e. [v5] Both failed on 2afae710e with the intended messages in the designer's scratch run (X-E1, X-E2); the implementer's in-place pre-check is the record that decides it.
- [v4] A release ends any unfinished indexing of that chat (auth or error pause, a job waiting for quiet, a batch in flight). The next send of the chat hands the indexer a new job; no persisted vector is lost (Risks).

## Maintainer rulings

- MC-9860 (2026-12-09): N in MC-9723 is 10 minutes. Rejected: 5 and 15 minutes.
- MC-9861 (2026-12-09): when the release persist reports that nothing can be written in this page (read-only page, hybrid retrieval or engine off, vectors over the size limit, no persist target), the idle store is still disposed; a later return re-embeds. Conflicts (foreign head, head-generation mismatch) and gated or failed persists keep the store resident, per I-8.
- MC-9723 (2026-12-08): used stores are released after an idle period, not on chat close and not kept resident.
- No open maintainer question remains.

## Requirements and scope

- R1: leaving a chat does not release a store a send used (MC-9723). The exit release of a prefetch-only store is unchanged.
- R2: a mapped store is released N after the later of its last use and its last vector write (MC-9860).
- R3: a store is never released while a send holds it. A send during an in-flight release reuses the same live store and cancels the release (I-8, F-1a).
- R4: the release awaits its persist on the shared chain. Key removal, `slot.dense` clear and dispose happen together, synchronously, and only after `written` or `nothing-to-write` (I-8 (b), F-1c).
- R5: `not-persisted` (gated, not-loaded, conflict, failed) leaves the store resident and retries later. `nothing-to-write` releases (MC-9861).
- R6 (N-1): an awaitable outcome that separates written, nothing to write and not persisted. `requestPersist` keeps its signature, its never-throw contract and its remember rule.
- R7: every release or eviction attempt starts from a timer fire, never from a promise continuation. After `not-persisted`, retries are at least N (idle) or `DENSE_EVICT_RETRY_MS` = 30 s (evicting) apart.
- R8 (conditional on E1 or E2 red on main): LRU eviction uses the same release instead of queue-then-dispose.
- Out of scope: any persisted format, key or commit order; `FOLDER_CAP` and `evictOverCap`; `denseIndexer.ts`; lore vectors; `.bin`/`.rtb`; UI; the prefetch-only exit release beyond record cleanup.

## Approach and stages

### Stage 1: `vectorPersist.ts` outcome (N-1)

Exported type:

```ts
export type PersistOutcome =
    | { kind: 'written' }
    | { kind: 'nothing-to-write', reason: 'unpersistable' | 'disposed' | 'not-wanted' | 'clean' | 'unwritable' }
    | { kind: 'not-persisted', reason: 'not-loaded' | 'gated' | 'foreign' | 'generation' | 'head-moved' | 'failed' }
```

There are exactly three kinds. `failed` is a reason under `not-persisted`, never a kind of its own. A "deferred" outcome is `not-persisted` with reason `not-loaded` or `gated`.

`runPersist(source, given, seg)` returns `Promise<PersistOutcome>` (never `failed`; a throw propagates as today). Mapping of every branch of `vectorPersist.ts:530-595` at 2afae710e (15 branches):

| # | line | condition | today returns | outcome |
|---|---|---|---|---|
| 1 | 532 | `!isPersistable(source)` | true | nothing-to-write: unpersistable |
| 2 | 532 | `modelKey === null` | true | nothing-to-write: unpersistable |
| 3 | 533 | `given === null && source.disposed` | true | nothing-to-write: disposed |
| 4 | 534 | `!source.loaded` | false | not-persisted: not-loaded (deferred) |
| 5 | 536 | gate `skip`: page not store2 (`:435`), vectors not wanted (`:436`), `getAppStore()` rejects (`:438-441`) | true | nothing-to-write: not-wanted |
| 6 | 537 | gate `gated`: hold or hidden (`:437`) | false | not-persisted: gated (deferred) |
| 7 | 540 | no rows, or every row has `seq > 0` | true | nothing-to-write: clean |
| 8 | 542 | dim < 1 or > `MAX_DIM` | true | nothing-to-write: unwritable |
| 9 | 553 | head is foreign (newer version) | true | not-persisted: foreign |
| 10 | 555 | head g differs from `persistedG` | true | not-persisted: generation |
| 11 | 564 | no rows to write | true | nothing-to-write: clean |
| 12 | 575 | no packed group fits | true | nothing-to-write: unwritable |
| 13 | 576 | head changed during the chunk writes | true | not-persisted: head-moved |
| 14 | 594 | head written (cleanup errors at `:584-593` are swallowed) | true | written |
| 15 | throw | `:570` chunk numbers exhausted, a rejecting `list`/`read`/`write` (`:547`, `:551`, `:571`, `:576`, `:579`), the `appVer` import (`:578`) | throws | reported by the adapter as not-persisted: failed |

Adapters:
- `requestPersist(source, rows)`: unchanged signature and early returns. Its op is `run: async () => !isDeferred(await runPersist(source, rows, seg))`. That is today's boolean exactly: false only for rows 4 and 6, so only deferred ops are remembered (`enqueue`, `:445-457`). Conflicts are not remembered, as today.
- New `persistWithOutcome(source: PersistSource): Promise<PersistOutcome>`. It never rejects.
  - If `!isPersistable(source)`, it returns `nothing-to-write: unpersistable` (same early return as `requestPersist`, `:603`).
  - Otherwise it calls `trackVectorSource(source)` and sets `let out: PersistOutcome = { kind: 'not-persisted', reason: 'failed' }`.
  - Then `await enqueue({ id: 'persist:' + seg, run: async () => { out = await runPersist(source, null, seg); return !isDeferred(out) } })` and returns `out`.
  - A throw leaves `out` as `failed`; `enqueue` logs it and does not remember the op. A deferred op is remembered under the same id as `requestPersist`'s, so a later drain re-runs it (it reads the store at run time; on a disposed store it is a no-op, row 3).
- The op runs on the same `chain`, so earlier queued ops of the same chat finish first (F-1c).

### Stage 2: `shadow.ts` residency

State: `residency: Map<string, Rec>` with `Rec = { holds, epoch, lastUse, retryAt, evict, timer, releasing }`. A record exists only for a held key or a key in `denseStores`.

- [v4] `rec = beginUse(key)` is the first statement of `runChroMemoryCore`; `endUse(key, rec)` is in a `finally` around its whole body. Both are synchronous and add no await to the core: G-ticks pins a lexical send at 58 microtask turns (`tests/hybrid.test.ts:263-272`).
  - `beginUse(key): Rec`: get or create the record; `holds++`, `epoch++`, clear the timer. If `rec.evict`: set it false and call `enforceCap(key)`. Return the record.
  - `endUse(key, rec)` never throws. If `residency.get(key) === rec`: `rec.holds--`; if 0, `rec.lastUse = Date.now()` and `arm(key)`. Otherwise (a discard deleted or replaced the record while the send held it) it leaves `rec` alone and calls `arm(key)`, which arms only the current record, if any, and returns while that record is held or absent. A store the stale send created after the discard then gets no timer until the key's next send or a cap eviction (bounded; the discard already deleted the folder, so no F-1 path).
- `arm(key)`: clear the record's timer.
  - If the key has no store, delete the record when `holds === 0` and return.
  - If `holds > 0` or `releasing`, return.
  - If `prefetchOnly.has(key)` and not `evict`, return (an unused prefetch is released only by its chat's exit).
  - Otherwise `setTimeout(() => fire(key, rec), max(0, due - Date.now()))`. Here `due = evict ? retryAt : max(lastUse + N, store.lastWriteAt + N, retryAt)`.
- `fire(key, rec)`:
  - Return unless `residency.get(key) === rec`. Clear `timer`.
  - Return if `holds > 0` or `releasing`. If the key has no store, delete the record and return.
  - If `Date.now() < due`, `arm(key)` and return. Otherwise `attempt(key, rec, store)`.
- `attempt(key, rec, store)`: record `e = rec.epoch`, `w = store.writeCount`.
  - Clean path: if `!store.hasUnpersisted()`, decide at once with outcome `nothing-to-write`. There is no await, so there is no window.
  - Persist path: otherwise set `releasing = true` and `outcome = await persistWithOutcome(store)`. The continuation runs synchronously from here.
  - If `residency.get(key) !== rec` (a discard replaced or deleted the record), return and touch nothing. Set `releasing = false`.
  - Cancel if `rec.epoch !== e`, `holds > 0`, `denseStores.get(key) !== store`, `store.disposed` or `store.writeCount !== w`. On cancel, `arm(key)` and stop.
  - Accept rule, stated positively: accept only when `outcome.kind` is `written` or `nothing-to-write`. Accept means, in one synchronous block: `denseStores.delete(key)`, `prefetchOnly.delete(key)`, `if (slot?.dense === store) slot.dense = null`, `store.dispose()`, `residency.delete(key)`.
  - Every other outcome (`not-persisted` with any reason, including `failed`): `retryAt = Date.now() + (evict ? DENSE_EVICT_RETRY_MS : N)`, then `arm(key)`.
- There is no loop. A continuation only calls `arm`, which only sets a timer. After `not-persisted` the next attempt is at least 30 s away. After a cancel, the next attempt needs a new due time (a use or a write). The one exception is an evicting key whose store got a `set`, which re-fires on the next macrotask. A `set` comes only from indexer batches, which are a macrotask plus an embed apart (`denseIndexer.ts:180-199`), or from a test.
- `not-loaded`: the clean path releases a not-loaded store that has no seq-0 rows. It holds nothing that is not on disk; the late `importLoaded` is a no-op on a disposed store (`dense.ts:195`), and `loadVectors` skips its persist when disposed (`vectorPersist.ts:635`). A not-loaded store with seq-0 rows gets `not-persisted: not-loaded` and retries after 30 s or N. By then `loadVectors`' `finally` has drained the remembered op (`vectorPersist.ts:633-636`).
- `discardChroMemoryIndex`: clear the record's timer and delete the record before the existing body. A continuation in flight then sees a different or absent record and returns.
- `releaseChroMemoryPrefetch`: when it deletes a key, also clear and delete that key's record.
- `resetChroMemoryShadowForTests`: clear every timer and `residency`.
- Test-only export: `denseStoreKeysForTests(): string[]` (map order, oldest first), beside `shadowLineCacheSizeForTests`. E1 and E2 must not use it.

### Stage 3: eviction (conditional)

Precondition: E1 or E2 shown red on 2afae710e (see Required tests). [v5] Designer scratch: both red (X-E1, X-E2); the in-place pre-check (Open items) decides. If neither is red, drop this stage, A10j, A10l, M25 and M29, leave C2 and C3 unchanged, and record that in the PR. In that case the old loop stays. An idle attempt in flight whose store the loop evicts cancels on `denseStores.get(key) !== store` or `store.disposed`.

- `denseStoreFor` keeps the reuse and insert order (`shadow.ts:183-193`). It replaces the loop at `:194-203` with `enforceCap(chatKey)`.
- `enforceCap(requested)`: `live` is the count of mapped keys without `evict`. While `live > DENSE_CHAT_CAP`, walk keys oldest first, skipping `requested` and evicting keys. On the key found, get or create its record, set `evict = true` and `retryAt = Date.now()`, call `arm(key)`, and decrement `live`.
- It never starts an attempt. A held key that is marked waits for its `endUse` (`arm` sets no timer while held). The first attempt is a `setTimeout(0)` macrotask after the marking send or prefetch.
- A use clears `evict` (`beginUse`) and calls `enforceCap(key)`, so another key is marked instead.

### Stage 4: `dense.ts`

- `DenseStore.writeCount` (read-only getter) and `DenseStore.lastWriteAt` (ms, initially 0). Both are updated in `set()` after the disposed check, using `Date.now()`. Only `set` creates seq-0 entries; `importLoaded` does not count as a write.
- `export const DENSE_RELEASE_IDLE_MS = 10 * 60_000` (MC-9860) and `export const DENSE_EVICT_RETRY_MS = 30_000`.

### Timeline

- Let `t_s` be the end of the last send's memory step and `t_w` the store's last `set`.
- With the real indexer, `t_w` is about the reply's end + `DENSE_IDLE_MS` (12 s of quiet: no chat in flight and the page visible, `denseIndexer.ts:37-44,169`) + embed time.
- The first attempt is at `max(t_s, t_w) + N`. The timer armed at `t_s` fires at `t_s + N`, sees `t_w + N` later and re-arms once for the remainder. It never adds a full N from the fire.
- Worst case: N after the last indexer batch. A send that embeds nothing is due N after its memory step, so the model's reply time is not counted as use (at most one reply's length earlier than "N after the reply"; within MC-9723's "N without use").
- After a `not-persisted` attempt at `T0`, the next attempt is at `max(T0 + N, due)` when idle, or `T0 + 30 s` when evicting.

## Expected files [v4]

- `src/ts/process/memory/chroMemory/vectorPersist.ts` (stage 1), `src/ts/process/memory/chroMemory/shadow.ts` (stages 2 and 3), `src/ts/process/memory/chroMemory/dense.ts` (stage 4).
- New `src/ts/process/memory/chroMemory/tests/vectorPersistOutcome.test.ts`: O1-O10 and C4.
- New `src/ts/process/memory/chroMemory/tests/vectorRelease.test.ts`: A10 to A10m and A10t.
- New `src/ts/process/memory/chroMemory/tests/vectorEvict.test.ts`: E1 and E2. They import only exports that exist at 2afae710e, so the file runs unchanged on main. The implementer may move the shared helpers into `tests/vectorReleaseFixtures.ts` if both test files can import it.
- Changed `src/ts/process/memory/chroMemory/tests/vectorPersistLifecycle.test.ts`: the cap guard is retimed (C2).
- Changed `src/ts/process/memory/chroMemory/tests/hybrid.test.ts`: the guard "a third chat disposes the oldest" is retimed (C3).
- [v4] Changed `src/ts/process/memory/chroMemory/tests/hybridIndexer.test.ts`: the auth half of "G-idx-err" is retimed (C5). Nothing else in the file changes.
- [v4] No other file. `denseIndexer.ts` is unchanged. The Existing-test sweep lists every other existing test that could reach the new timer and why it needs no change.

## Invariants and compatibility

- I-1: no change to any persisted format, key, chunk or head layout, commit order (chunks before head, `vectorPersist.ts:569-579`), `FOLDER_CAP`, or `.bin`/`.rtb` content. MC-175, MC-223 and MC-350 are untouched: the release only decides when an existing persist runs and when a store is dropped from memory.
- I-6 and existing persist APIs: `requestPersist`, `loadVectors`, `flushVectorPersist`, `holdVectorPersist`, `requestDeleteFolder`, `dropVectorsUnlessWanted` and `sweepVectorsAtBoot` keep their signatures and behaviour.
- I-8 (Agents/stages/1619/PLAN.md):
  - (a) A send during or after a release sees every vector persisted so far: the live store holds them, or the disk does.
  - (b) The persist completes before the key leaves `denseStores`.
  - (c) No fresh store for the same chat is built while an older snapshot of that chat is queued.
  - (d) App kill between the release decision and persist completion: the store is still resident, so unwritten vectors are lost from disk and re-embedded on the next send. The folder stays readable at its previous head. This is a stated limitation (A10g).
- I-8 (b) refinement: a store with no seq-0 rows is released without a persist. This is equivalent, because `runPersist` would return at `vectorPersist.ts:540` (clean) for such a store anyway. seq > 0 marks are set only after the head write (`:579-580`), and a folder delete resets live marks to 0 (`resetLiveMarks`, `:526-528`).
- R-10 is narrowed. A clean store is now released on a hidden page when its timer fires, because no write is needed. A store with unpersisted rows still waits for visibility.
- MC-9861 cases released as `nothing-to-write`:
  - gate skip: not store2, hybrid or engine off, or `getAppStore()` rejecting (kept for the page's life);
  - unpersistable (`:532-533`);
  - dim out of range (`:542`) or no group fits (`:575`).
- Cases MC-9861 makes transparent:
  - `packChunks` dropping one oversize row while others fit (`:376-380`) still gives `written`, and the release then drops that row;
  - rows of a second dimension are filtered (`:543`) and can make `:564` report clean.
  - Both re-embed on return.
- Conflicts (foreign, generation, head-moved) stay `not-persisted` and keep the store resident, with a retry every N (idle). That is today's residency.
- Remembered-op identity: `persistWithOutcome` and `requestPersist` share the op id `persist:<seg>`. A deferred op of either replaces a remembered op of the other, as two `requestPersist` calls do today. The only `given`-rows caller left after stage 3 is `releaseChroMemoryPrefetch` (`shadow.ts:239`). Its store has no seq-0 rows, so replacing its op loses nothing.

## Acceptance scenarios [v4]

- A10: leaving keeps a used store; release N after last use; a use resets the time; a held send blocks release.
- A10t: release N after the last vector write, not 2N.
- A10b and A10b-switch: send during a held release (same slot, and a new slot through `denseStoreFor`).
- A10c: send after a completed release reads everything from disk.
- A10d: order; the key leaves only after the head write.
- A10e and A10e-switch: no older-over-newer; the next persist is not skipped.
- A10f: gated (hidden, hold) and failed persists keep the store resident and retry.
- A10g: app kill mid-persist (diagnostic).
- A10h: a write during the release cancels it; the due time follows writes.
- A10i: discard during a held release.
- A10j: bounded eviction retry (failing write, not-loaded store).
- A10k: clean store released on a hidden page with no I/O.
- A10l: a use cancels an eviction and the cap picks another key.
- [v4] A10m: an idle release during an auth pause ends that chat's indexer job; the pause end embeds nothing; the next send builds a store from disk and indexing resumes.
- O1-O10, C4: the persist outcome and the unchanged remember rule.
- E1, E2: the eviction reproducers.
- [v4] C1: every existing test in the Existing-test sweep, each with its own before/after entry. C2, C3, C5: existing guards retimed, intent unchanged.

## Fixture helpers (MC-329: real producer, no hand-built chunk or head bytes) [v5]

`vectorRelease.test.ts` and `vectorEvict.test.ts` copy the setup of `vectorPersistLifecycle.test.ts:1-60`:
- happy-dom;
- the hoisted `h` with `db` and `store`;
- the `database.svelte` mock (`appVer`) and the `appStore` mock returning `h.store`;
- `mem = createMemoryByteStore()` (`src/ts/process/files/tests/memoryByteStore.ts`) and `h.store = mem`;
- `setPageStorageMode({ kind: 'store2' })`;
- `resetInFlightForTest()` and `resetChroMemoryShadowForTests()` in `beforeEach` and `afterEach`;
- `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })`;
- `console.warn` mocked.

Vectors come from the real indexer (`scheduleDenseIndexing`) embedding into a real `DenseStore` and are written by the real `requestPersist`/`runPersist` path. Reads go through the real `loadVectors`.

- `chat = paraphraseChat(...)` as in the lifecycle file (30 dropped units). `EDITED7` = `chat.texts` with `[7]` suffixed " (edited)"; `EDITED79` also edits `[9]`. Sends with edits pass `raws: chat.texts`, so record keys are unchanged and only the unit text changes (as R1 at `vectorPersistLifecycle.test.ts:133-140`, which resets the shadow before that send, so its index is fresh).
- [v5] Fixture rule F-SW: an edit sent with unchanged `raws` reaches the index only through a fresh slot index. `ChatUnitIndex.reconcile` keys records by `chatId + rawHash` (`chatIndex.ts:37-45`) and keeps the units it already holds for known keys (`chatIndex.ts:101-108`); the slot keeps its index while the chat key is the same (`shadow.ts:488-497`). So every edited send (`EDITED7`, `EDITED79`) whose slot already holds the chat with the older text is preceded by `send(null, { chatId: SWITCH })`. That send has no embedder, so it builds no store (`fuseWithDense` returns before `denseStoreFor`, `shadow.ts:423-428`), schedules no job (`shadow.ts:723`) and, under the fix, leaves no residency record (Stage 2 `arm`, no store); it only replaces the slot. The edited send then builds a fresh index and `denseStoreFor` reuses the chat's store from `denseStores` (`shadow.ts:183-186`). Each such send asserts its premise: `trace.rebuildCause === 'chat-switch'`, `lastJob.units()[7]` (or `[9]`) ends with "(edited)", and `lastJob.store` is the expected store. An edited send whose slot index already holds that text (A10b and A10c re-sending `EDITED7` after the helper) needs no switch. Executed: X-SW (the v4 form leaves unit 9 out of the index), X-H1 (the v5 form puts unit 7 in). The existing guard `hybrid.test.ts:386` ("the same raw text with a new wrapped text gets no vector after a switch") relies on the same rule.
- [v5] `SWITCH = 'switch'`, a chat id no row uses for anything else. `editedUnits()` = the number of `lastJob.units()` whose text contains "(edited)".
- `send(embedder, { chatId = CHAT, texts, raws, countBlock })`: `buildSend` + `runChroMemorySafely` with `deps({ embedder, scheduleDense: hand, countBlock })` (`denseFixtures.ts:108-113`; `over` spreads last). `hand` records `lastJob` and calls the real `scheduleDenseIndexing`. It returns the published trace. [v5] `countBlock` goes into `over` only when given, because spreading `countBlock: undefined` would replace the default counter. `lastJob` changes only on a send with an embedder (`shadow.ts:723`), so after a `SWITCH` send it still names the previous job.
- `sendWaiting(embedder, opts)`: a send while timers advance `DENSE_LOAD_WAIT_MS + 1` (lifecycle file `:74-78`).
- `idle()`: `advanceTimersByTimeAsync(DENSE_IDLE_MS + 2000)` then `flushVectorPersist()`.
- `settle()`: `advanceTimersByTimeAsync(0)`, `flushVectorPersist()`, `advanceTimersByTimeAsync(0)`.
- `to(t)`: `advanceTimersByTimeAsync(t - Date.now())`, using absolute fake times.
- `N = DENSE_RELEASE_IDLE_MS`; `R = DENSE_EVICT_RETRY_MS`.
- `docCount(e)`: the embedder spy's document count (`conceptEmbedder` records `documents` and `queries`, `denseFixtures.ts:53-70`).
- `readHead(chatId = CHAT)` and `seg(chatId)`: `segOf(chatKeyOf(OWNER, chatId))`.
- `keyOf(chatId)`: `chatKeyOf(OWNER, chatId)`.
- `gatedStore()`: copied from `vectorPersistLifecycle.test.ts:92-110` (reads wait for `open()`).
- `deferredStore(pred)`: a `ByteStore` over `mem`. `write(key)` for a key where `pred(key)` is true and `open()` was not yet called waits on a gate before delegating to `mem.write`. Everything else delegates at once. It returns `{ store, open(), held(): number }`, where `held` counts writes waiting. Install it with `h.store = d.store`; `openGate` resolves `h.store` per op, so the swap takes effect at the next op. [v5] `held()` rises when a matching write starts waiting and falls when it proceeds after `open()`; reads, lists and deletes delegate at once (executed X-H3, X-H4). Predicates:
  - `chunks(c)` = `k.startsWith(folderPrefix(seg(c))) && k !== headKey(seg(c))`;
  - `head(c)` = `k === headKey(seg(c))`.
- `firstSession(chatId = CHAT)`: `send(e)`, `idle()`. Asserts `docCount(e) === 30` and `readHead(chatId).g === 1`. Returns `e`.
- `residentWithUnpersisted(chatId = CHAT)` [v5]:
  1. `firstSession(chatId)`: head g=1. `s0 = lastJob.store`; assert `!s0.hasUnpersisted()`.
  2. Set `mem.failWrite = (k) => k.startsWith(folderPrefix(seg(chatId))) ? new Error('synthetic') : null`.
  3. `sw = send(null, { chatId: SWITCH })` (F-SW). Assert `sw.chatKey === keyOf(SWITCH)` and `sw.rebuildCause === 'chat-switch'`.
  4. `tr = send(e1, { chatId, texts: EDITED7, raws: chat.texts })` with a fresh `conceptEmbedder()` (same model key); `tE = Date.now()`. Premises: `tr.rebuildCause === 'chat-switch'`, `lastJob.store === s0`, `lastJob.units()[7].text` ends with "(edited)", `editedUnits() === 1`.
  5. `idle()`. The real indexer embeds unit 7 at once (its `quietSince` survives from the first session, `denseIndexer.ts:37-44,64-71`), `set`s it with seq 0, and the indexer's exit persist (`denseIndexer.ts:206`) throws on the first chunk write. That is `enqueue`'s catch: one `console.warn`, not remembered, nothing marked.
  6. `mem.failWrite = null`.
  7. Asserts: `docCount(e1) === 1`, `readHead(chatId).g === 1`, `s0.hasUnpersisted()`, `!s0.disposed`, and exactly one new `console.warn` call since step 4.
  8. Returns `{ s0, W: s0.lastWriteAt, tE }`.
  - Disk holds g=1 with unit 7's old vector; memory holds the new one unpersisted. The same store stays in the (new) slot and in `denseStores`.
  - Executed on main (X-H1, X-H2): every assertion holds, for `CHAT` and for chat `a`, and `W === tE` (the embed lands at the send's fake instant). So under the fix the record's due time after the helper is `tE + N = W + N`, and `to(W + N + 1)` is past it.
- [v5] Reference implementation: every helper above, as executed, is in `v5scratch/v5release.test.ts` (outside the repository). On main it stands in for `s0.lastWriteAt` with a wrapper on `s0.set` that records `Date.now()` after a set on a live store; the fix's getter replaces the wrapper. The implementer may copy the rest as is.
- Dispose spy: `const orig = s0.dispose.bind(s0); vi.spyOn(s0, 'dispose').mockImplementation(() => { atDispose = mem.writes.at(-1); calls++; orig() })`.
- `unit(i)` = `lastJob.units()[i]`; a manual write is `s0.set(unit(i), conceptVector(unit(i).text))`.

`vectorPersistOutcome.test.ts` copies the setup of `vectorPersist.test.ts:1-120` (`newStore`, `fill`, `segOfChat`, `readHead`, `reload`, `setVisibility`, the mem store) and uses real timers.

## Required tests [v4] [v5]

"Guard" = guard of a new rule, normally with no pre-fix base (the timer or API is absent on main, and a missing export is not a failure), so the mutants below prove each guard. C2's spy assertion and A10l are red on main because main disposes before it persists; they are guards of the new order, not reproducers. W = `s0.lastWriteAt` after the step named. [v5] Rows marked [v5] changed in v5. Every row's steps that can run on main were executed; the X-id in the fixture column points at the Executed premises entry, which also names the steps that need the fix and were not run.

| id | scenario, steps and assertions | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| O1 | `fill(s,3)`; `persistWithOutcome(s)` is `{kind:'written'}` and head g=1. Again with no new rows: `nothing-to-write`/`clean` (row 7) | guard | n/a | newStore, mem |
| O2 | `s.loaded = false`, fill: `not-persisted`/`not-loaded`; no `lists`/`reads`/`writes`. `s.loaded = true`, then a hold and its release (drain): head g=1 (the op was remembered) | guard (M18b) | n/a | same |
| O3 | hidden, fill: `not-persisted`/`gated`, no writes; visible: head g=1. Repeat under `holdVectorPersist()`: `gated`; release: written | guard (M18b) | n/a | same |
| O4 | `mem.failWrite = () => new Error('x')`, fill: `not-persisted`/`failed`, `console.warn` called once. Clear `failWrite`; hidden then visible, hold then release, flush: `mem.writes` empty (not remembered) | guard (M30 via A10f; checks the throw mapping) | n/a | same |
| O5 | G21 shape (`vectorPersist.test.ts:481-493`): persist g=1, set head g=9 with `encodeHead`, fill 1 more: `not-persisted`/`generation`; writes unchanged, head g=9 | guard | n/a | same |
| O6 | head-moved: as `vectorPersist.test.ts:495-511` (`failRead` moves the head on the second head read): `not-persisted`/`head-moved`; head g=4, chunks [1] | guard | n/a | same |
| O7 | owner '' : `nothing-to-write`/`unpersistable`; a store with `modelKey` null through `runPersist` (use `persistWithOutcome` on a `DenseStore` never given `useModel`) gives `unpersistable`. A disposed store: `nothing-to-write`/`disposed` | guard | n/a | same |
| O8 | newer-version head (G7 shape, `vectorPersist.test.ts:366-370`, the existing hand-built convention for foreign heads): `not-persisted`/`foreign`; `mem.files` unchanged | guard | n/a | same |
| O9 | MC-9861: `h.db.ltmSettings = { retrieval: 'lexical' }` gives `nothing-to-write`/`not-wanted`; page mode reset (unset) gives `not-wanted`; `h.store = null` (getAppStore rejects) gives `not-wanted`. A store filled at dim `MAX_DIM + 1` gives `unwritable` (row 8). One unit whose key is 1.1 MB (chunk JSON over `MAX_CHUNK_JSON_BYTES`) gives `unwritable` (row 12) | guard | n/a | real `DenseStore`; `h.db` patch |
| O10 | chain order (F-1c): a deferred chunk write holds a `requestPersist(s)` op; `p = persistWithOutcome(s2)` (another chat) has not resolved after `setTimeout(0)`; `open()`; `p` resolves `written` only after the held op's head write (`mem.writes` order) | guard (M32) | n/a | `deferredStore` variant over mem |
| C4 | G21 shape: moved head (g=9), `fill`, `requestPersist`, flush. Then hidden, visible, `holdVectorPersist()` and release, flush: `mem.lists`, `mem.reads` and `mem.writes` lengths unchanged since the conflict | compatibility guard (passes before and after: main never remembers a conflict); kills M24 | n/a | newStore/fill/mem |
| A10 | (i) `send`, `idle()`, `releaseChroMemoryPrefetch(OWNER, CHAT)`: store not disposed, key present. (ii) `send`, `idle()`; `to(W+N-1000)`; send the same texts (nothing to embed, W unchanged); `to(Date.now()+N-1000)`: resident; advance 2000, `settle()`: disposed, key absent. (iii) `send`, `idle()`; at `W+N-1000` start a send whose `countBlock` awaits a held promise (assert the spy was called while pending); `to(W+2N)`: resident; resolve, await the send, `settle()`; `to(Date.now()+N+1)`, `settle()`: disposed | guard (M12, M14, M15) | n/a | shared; held `countBlock` (it runs in `packForRoom` after the dense step, `shadow.ts:579-587`) |
| A10t | `send`, take `tS = Date.now()`, `idle()`. Assert `W > tS`. `to(W+N-1)`: not disposed, `denseStoreKeysForTests()` has the key. `to(W+N+1)`, `settle()`: disposed, key gone | guard (M23, M26) | n/a | shared |
| A10b | `residentWithUnpersisted()`. `d = deferredStore(chunks(CHAT))`. `to(W+N+1)`, advance 0: `d.held() === 1`, key present, not disposed. Send `EDITED7` (same slot) with fresh `e2`: `lastJob.store === s0`, `vectors === 30`, state `ready`. `d.open()`, `settle()`: s0 not disposed, key present. `idle()`: `docCount(e2) === 0`. `to(Date.now()+N+1)`, `settle()`: released by the clean path, head g=2 | guard (M13, M17a, M20) | n/a | shared + `deferredStore` |
| A10b-switch [v5] | `residentWithUnpersisted()`; send chat `other` with a fresh `conceptEmbedder()`, `idle()` (its last write lands about 14 s after W, so its due time is after `W+N+1`; executed). `d = deferredStore(chunks(CHAT))`. `to(W+N+1)`, advance 0: CHAT's attempt holds; other's is not due yet. Send CHAT `EDITED7` with fresh `e2` (new slot, `denseStoreFor` reuse): `lastJob.store === s0`, `vectors === 30`, `ready`, and [v5] `trace.rebuildCause === 'chat-switch'`. `open()`, `settle()`: s0 not disposed, key present. `idle()`: `docCount(e2) === 0` | guard (M17b, M20; the F-1a new-slot path) | n/a | same; X-A10b-switch |
| A10c | `residentWithUnpersisted()`; `to(W+N+1)`, `settle()`: disposed, key absent, head g=2. Send `EDITED7` in the same slot with fresh `e2`: `vectors === 30`, `ready`; `idle()`: `docCount(e2) === 0` | guard (M19, M21, M27) | n/a | shared |
| A10d | As A10b but `d = deferredStore(head(CHAT))` and the dispose spy installed. `to(W+N+1)`, advance 0: the chunk was written, the head is held; key present, not disposed. `open()`, `settle()`: spy called once with `atDispose === headKey(seg)`; key gone | guard (M13, M20) | n/a | shared + `deferredStore(head)` |
| A10e [v5] | (e1) A10b through `open()`, `settle()`, asserting s0 not disposed; then `send(null, { chatId: SWITCH })` and send `EDITED79` (raws `chat.texts`) with fresh `e`. Premises: `rebuildCause === 'chat-switch'`, `lastJob.store === s0`, `lastJob.units()[9]` ends with "(edited)", `editedUnits() === 2`. `idle()`: `docCount(e) === 1`, head g=3. `resetChroMemoryShadowForTests()`, `h.store = mem`, send `EDITED79` with fresh `e3`, `idle()`: `docCount(e3) === 0`. (e2) A10c through its release, its same-slot send and an `idle()`; then the `SWITCH` send and `EDITED79` with fresh `e` (premise: `lastJob.units()[9]` edited and `lastJob.store` is the store the A10c send built), `idle()`: `docCount(e) === 1`, head g=3; reload as e1: 0 documents | guard of I-8 (c) (e1: M17a by its not-disposed step; e2: M21) | n/a | shared + `deferredStore`; X-A10e |
| A10e-switch [v5] | A10b-switch through `open()`, `settle()`; the `SWITCH` send; send CHAT `EDITED79` with fresh `e` (premises: `lastJob.store === s0`, `lastJob.units()[9]` edited), `idle()`: head g=3; reset, `h.store = mem`, send `EDITED79` with fresh `e3`, `idle()`: `docCount(e3) === 0` | guard (M17b) | n/a | same; X-A10e-switch |
| A10f | `residentWithUnpersisted()`. (i) hidden; `to(W+N+1)`, `settle()`: resident, `mem.writes` unchanged. Visible: the remembered op writes g=2; `settle()`; `to(Date.now()+N+1)`, `settle()`: released. (ii) the same with `holdVectorPersist()` instead of hidden, and release instead of visible. (iii) `mem.failWrite` on `seg(CHAT)` before the fire; `to(W+N+1)`, `settle()`: resident (outcome failed). Clear it; `to(Date.now()+N+1)`, `settle()`: head g=2, released | guard (M18a, M27, M30) | n/a | shared |
| A10g | `residentWithUnpersisted()`; `d = deferredStore(head(CHAT))`; `to(W+N+1)`, advance 0 (on the fix the chunk is written and the head is held). Kill: never `open()`; `resetChroMemoryShadowForTests()` (it resets the persist chain via `resetVectorPersistForTests`); `h.store = mem`. Fresh send `EDITED7` with `e2`: `readHead().g === 1`, `trace.dense.vectors === 29` (the head's unit 7 hash is stale); `idle()`: `docCount(e2) === 1`, head g=2; reset, `h.store = mem`, a send `EDITED7` with fresh `e3` and `idle()`: `docCount(e3) === 0` (the head lists only readable chunks). The orphan chunk is recorded, not asserted | diagnostic (I-8 (d); assertions hold before and after) | n/a | shared + `deferredStore(head)` |
| A10h | (i) `residentWithUnpersisted()`; `d = deferredStore(head(CHAT))`; `to(W+N+1)`, advance 0; `s0.set(unit(11), ...)` while held; `open()`, `settle()`: resident. `to(s0.lastWriteAt+N+1)`, `settle()`: head g=3, released; [v5] reload: reset, `h.store = mem`, send `EDITED7` (raws `chat.texts`) with fresh `e`, `idle()`: `docCount(e) === 0`. (ii) `send`, `idle()`; at `W+N-1000` `s0.set(unit(11), ...)`; `to(W+N+1)`: resident; `to(s0.lastWriteAt+N+1)`, `settle()`: released | guard (M22, M23) | n/a | shared; X-A10h |
| A10i [v4] | `residentWithUnpersisted()`; `d = deferredStore(chunks(CHAT))`; `to(W+N+1)`, advance 0 (held). `discardChroMemoryIndex(keyOf(CHAT))`. Send CHAT (original texts, new slot, new record, new store s1; it loads g=1 because the delete is queued behind the held op) with the dispose spy on s1; take `tS1 = Date.now()` right after this send returns. `open()`, `settle()`: `mem.deletes` has `headKey(seg)`, s1 not disposed, then s1's own persist rewrote the folder from g=1. `to(tS1+N-1000)`: s1 resident; `to(max(tS1, s1.lastWriteAt)+N+1)`, `settle()`: s1 released, spy count 1 | guard (discard path and record binding) | n/a | shared |
| A10j [v4] [v5] | (i) `residentWithUnpersisted('a')`, `sa = lastJob.store`. `mem.failWrite` on `seg('a')`. `send` b, `send` c (each with a fresh `conceptEmbedder()`), take `L = mem.lists` count for `folderPrefix(seg('a'))`; advance 1000: count `L+1`, sa not disposed. Advance `R`: `L+2`. Clear `failWrite`; advance `R`, `settle()`: head of a g=2, sa disposed, `denseStoreKeysForTests()` is `[b, c]`. (ii) not-loaded: `h.store = gatedStore()`; `sendWaiting` chat a; `sa.set(unit(0), ...)`; `sendWaiting` b and c; advance 1000 returns: sa resident. `open()`, `settle()`, advance `R`, `settle()`: a's folder holds unit 0's row (`loadPersisted` for chat a returns it), sa disposed. [v5] On main the same end state is reached through the old loop (executed: sa is disposed at c's send, and after `open()` and R a's folder holds unit 0; by reasoning the path is the snapshot op, remembered while sa is not loaded and drained by `loadVectors`' `finally`), so (ii)'s force is the "sa resident" step and M25 | guard (M25) | n/a | shared; `gatedStore`; X-A10j |
| A10k | `firstSession()` (g=1, clean). Hidden. Record the `lists`/`reads`/`writes` lengths. `to(W+N+1)`: disposed, key gone, the three lengths unchanged | guard (M28, M33) | n/a | shared |
| A10l | `residentWithUnpersisted()` (key K = CHAT); `d = deferredStore(chunks(CHAT))`; `send` b, `send` c, advance 0 (K's evicting attempt holds). Send K `EDITED7`: `vectors === 30`. `open()`, `settle()`, advance `R+1`, `settle()`: K's store not disposed, `denseStoreKeysForTests()` is `[c, K]`, b's store disposed. [v5] On main the K send gets 29 vectors (the old loop disposed K at c's send; executed), so the row is red on main like E1 and exists only with stage 3 | guard (M29) | n/a | shared + `deferredStore`; X-A10l |
| A10m [v4] [v5] | `firstSession()` (g=1, clean); `s0 = lastJob.store`. `bad`: an embedder with model key `'concept-v1'` (`conceptEmbedder`'s default, so `useModel` keeps s0's rows), `embedQuery` returning `conceptVector(t)`, and `embedDocuments` that pushes its texts to `bad.calls` and rejects with `new Error('{"error":{"code":"invalid_api_key"}}')` (shape of `hybridIndexer.test.ts:56-67`). `end = beginInFlight('chat', { target: { chaId: OWNER, chatId: CHAT } })`; [v5] `send(null, { chatId: SWITCH })` (F-SW; assert its `rebuildCause === 'chat-switch'`); send `EDITED7` (raws `chat.texts`) with `bad`; `tS = Date.now()`; `end()`. [v5] Premises: the send's `rebuildCause === 'chat-switch'`, `lastJob.store === s0`, `lastJob.units()[7]` ends with "(edited)". Advance `DENSE_IDLE_MS - 1`: `bad.calls.length === 0`; advance 1: `bad.calls.length === 1`, `bad.calls[0].length === 1`, `currentDensePause().until === tS + DENSE_IDLE_MS + PAUSE_AUTH_MS`; advance 2000 and `flushVectorPersist()` (together the v4 `idle()`): `bad.calls.length === 1`, `!s0.hasUnpersisted()`; record `w0 = mem.writes.length`. `to(tS+N+1)`, `settle()`: `s0.disposed`, key absent from `denseStoreKeysForTests()`, `mem.writes.length === w0`. Advance `PAUSE_AUTH_MS`: `bad.calls.length === 1`. Send `EDITED7` with fresh `e2 = conceptEmbedder()`: `lastJob.store !== s0`, `trace.dense.vectors === 29`. `idle()`: `docCount(e2) === 1`, `readHead().g === 2` | guard (M33) | n/a (main has no release: at `tS + 612 000` its indexer embeds again; executed, 2 calls by `tS + 1 200 001`) | shared; `beginInFlight` from `inFlightWork`; X-A10m |
| E1 [v5] | `residentWithUnpersisted()` (fresh `e1` for the edit; v5 helper with its `SWITCH` send). `d = deferredStore(chunks(CHAT))`, `h.store = d.store`. `send` b, `send` c (same embedder), `advanceTimersByTimeAsync(0)` (a no-op on main; on the fix it starts the evicting attempt, which holds). Send CHAT `EDITED7` with fresh `e2`: assert `trace.dense.vectors === 30`. `open()`, `idle()`: assert `docCount(e2) === 0` | regression reproducer; [v5] RED ON MAIN in the designer's scratch run (X-E1), independent confirmation pending | main 2afae710e: the eviction queues the snapshot and disposes; the CHAT send builds a fresh store whose `loadVectors` reads g=1 directly, and unit 7's stale hash fails `get`: `expected 29 to be 30`; then `expected 1 to be 0` (executed: the first assertion fails with `expected 29 to be 30`; the diagnostic run of the same steps gives `docCount(e2) === 1`) | shared + `deferredStore`; main exports only; X-E1 |
| E2 [v5] | As E1 without its assertions through `open()`, `idle()`. [v5] `send(null, { chatId: SWITCH })` (F-SW). Send CHAT `EDITED79` with fresh `e3`; premises: `lastJob.units()[9]` ends with "(edited)" and `editedUnits() === 2`. `idle()`: premise `docCount(e3) === 1` (the edit was embedded, so a missing g=3 can only be the skipped persist); assert `readHead().g === 3`. Reset, `h.store = mem`, send `EDITED79` with fresh `e4`, `idle()`: `docCount(e4) === 0` | regression reproducer; [v5] RED ON MAIN in the designer's scratch run (X-E2), independent confirmation pending | main: the held snapshot op writes g=2 after `open()`; the fresh store holds `persistedG` 1, so each later persist returns at `vectorPersist.ts:555`: `expected 2 to be 3`; reload `expected 1 to be 0` (executed: the premises hold and the row fails with `expected 2 to be 3`; the diagnostic run gives `persistedG` 1 against head g=2 and a reload `docCount(e4) === 1`) | same; X-E2 |
| C1 [v4] | every existing test listed in the Existing-test sweep, except C2, C3 and C5, with the per-test before/after stated there | compatibility guard (each row says whether it passes before and after) | n/a | existing |
| C2 [v5] | cap guard (`vectorPersistLifecycle.test.ts:284-297`): after `send(c)`, `settle()`; then `disposed`, head chunks 1, and a dispose spy saw the head written first (`atDispose === headKey(seg('a'))`, the spy installed before the three manual sets) | [v5] split class. The retimed existing assertions (`settle()`, then `disposed`, head chat a, chunks 1) are a compatibility guard: they pass on main (executed) and on the fix. The added dispose-spy assertion is a guard of the new release order and fails on main (executed: `expected undefined to be 'derived/chromemory-vectors/<seg(a)>/head'`, because main disposes before any write); it exists only with stage 3 and kills M13 | main 2afae710e, spy assertion only: `expected undefined to be '<headKey(seg('a'))>'` | existing; X-C2 |
| C3 [v5: executed] | `hybrid.test.ts:398-408` (real timers, page mode unset): after `send({chatId:'C'})`, await a real `setTimeout(0)`, then `flushVectorPersist()`, then another real `setTimeout(0)` (the order of `settle()`), then `expect(storeA.disposed).toBe(true)`. The return row (`building`, vectors 0) is unchanged. The outcome is `nothing-to-write`/`not-wanted` (gate skip), so the store is released | compatibility guard (timing change only); [v5] the edited file passes on main (X-C3) | n/a | existing; X-C3 |
| C5 [v4] | `hybridIndexer.test.ts:266-274`, "G-idx-err", auth half only. Replace the single advance of `PAUSE_AUTH_MS - 1` (`:271`) and its two checks with: advance `PAUSE_AUTH_MS / 2`; `await send(auth.embedder)` (same embedder); expect `auth.calls` length 1; advance `PAUSE_AUTH_MS / 2 - 1`; expect 1; advance 1; expect 2. The first advance of `DENSE_IDLE_MS` and its check (`:269-270`) and the network half (`:276-285`, 72 s in total) are unchanged. Timeline (t0 = the first send): embed 1 at t0 + 12 000, pause until t0 + 612 000 (`dense.ts:369-372`). The second send at t0 + 312 000 returns on the pause before any query (`shadow.ts:438-442`); on the fix its `beginUse` clears the release timer due at t0 + 600 000 and `endUse` re-arms it for t0 + 912 000. Its new job's tick plans the pause end, t0 + 612 000 (`denseIndexer.ts:84-85,106,221-229`), where the run embeds again. The three timer instants differ (600 000 cleared, 612 000, 912 000) | compatibility guard, timing change only, intent unchanged (the 600 s and 60 s pause lengths); passes on main and on the fix; [v5] the edited file passes on main in full (X-C5); the fix side is DESIGNED, NOT DEMONSTRATED | n/a (the unchanged guard on the fix fails at `:274`, 1 call where 2 are expected, by reasoning: the release at t0 + 600 000 makes `isLive` false and the tick at t0 + 612 000 drops the job) | existing file |

Demonstration rule for E1 and E2: before any implementation, the implementer runs `vectorEvict.test.ts` alone on a scratch copy of 2afae710e (outside the repository; node vitest, not pnpm, through a junction). E1 counts only if it fails with `expected 29 to be 30`, and E2 only with `expected 2 to be 3`. An import, setup or timeout failure does not count. Record the command and output in the PR. If neither fails, apply the stage 3 drop rule. Both must pass on the fix. [v5] First run the helper checks on the same scratch copy (the `residentWithUnpersisted` premises for `CHAT` and `a`, and both `deferredStore` predicates, as X-H1 to X-H4); they must pass on main. A helper that fails there is a fixture defect: return it to the designer with the output, and do not count E1 or E2 either way. A failure of an E1/E2 premise assertion (F-SW premises, E2's `docCount(e3) === 1`) is a setup failure, not a reproduction.

[v4] C5 in the same scratch run: apply the C5 edit to the scratch copy of `hybridIndexer.test.ts` and run that file on 2afae710e. It must pass on main. If it fails on main, stop and return to the designer with the output; do not adjust the timing by hand. On the fix, the changed file must pass in full.

## Executed premises [v5]

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8` at 2afae710e (`git rev-parse HEAD` = 2afae710e1bea449f8d167191f10f800f0b6ebc5), status before and after: only untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`; `git diff --stat` empty; no file under the worktree changed during the runs (X-WT). Runtime: Vitest 4.1.12 from the worktree's `node_modules` junction (to `C:/Projects/RisuAI/node_modules`), happy-dom, fake `setTimeout`/`clearTimeout`/`Date` in the shadow files and real timers in the outcome file. No implementation of the plan exists, so nothing below ran against the fix.

Scratch directory S = `C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/v5scratch`. Command (run with the worktree as the working directory; FILTER names the scratch file or files):

`node C:/Projects/RisuAI/.claude/worktrees/1632-t8/node_modules/vitest/vitest.mjs run --root C:/Projects/RisuAI/.claude/worktrees/1632-t8 --dir S --config S/vitest.v5.config.mts FILTER`

The config spreads the worktree `vitest.config.ts` and adds `server.fs.strict: false`, the absolute `setupFiles` path and a scratch `include` (the gate1-r4 setup). `v5release.test.ts` and `v5evict.test.ts` copy the setup of `vectorPersistLifecycle.test.ts:1-60` and implement the v5 helpers. `v5outcome.test.ts` copies the setup of `vectorPersist.test.ts:1-125`. `make-copies.cjs` writes copies of `hybridIndexer.test.ts` (unchanged as `hicontrol.test.ts`; with the C5 edit as `c5copy.test.ts`) and of `hybrid.test.ts` (with the C3 edit as `c3copy.test.ts`), rewriting only relative imports to absolute paths.

Where a row's next step needs the fix, the scratch test stops there. Where a later premise can still be checked, it uses one of two ANALOGUE steps and says so:
- `requestPersist(s0)` for the fix's persist-path attempt: same op id `persist:<seg>`, same chain, same `runPersist(s0, null, seg)`.
- `resetChroMemoryShadowForTests()` then `h.store = mem` for an accept: it drops the slot too, whereas the fix keeps the slot's index.

Analogue results are evidence for the disk and chain premises only, never for the release rule.

Results: `v5release.test.ts` 30 tests, 29 passed, 1 failed (C2's new spy assertion, expected). `v5evict.test.ts` 4 tests, 2 failed (E1, E2, expected), 2 diagnostics passed. `v5outcome.test.ts` 11 passed. `c5copy` 18 passed, `hicontrol` 18 passed, `c3copy` 30 passed. Combined verbose run (`all-run-verbose.txt`): `Tests 3 failed | 42 passed (45)`; the three failures are exactly E1 `expected 29 to be 30`, E2 `expected 2 to be 3` and C2 `expected undefined to be 'derived/chromemory-vectors/7-f0e42d91...'`.

| X-id | File > test | What ran on main | Output (from the logs) |
|---|---|---|---|
| X-H1 | `v5release` > helpers > residentWithUnpersisted (CHAT) | `firstSession` and every step and assertion of the v5 helper | PASS; `residentWithUnpersisted(chat): tE=1796780054564 W=1796780054564 W-tE=0 docCount(e1)=1 g=1 unpersisted=true` |
| X-H2 | same > residentWithUnpersisted for chat a | the helper for `a` (A10j) | PASS; `W-tE=0 docCount(e1)=1 g=1 unpersisted=true` |
| X-H3 | same > deferredStore(chunks) | `requestPersist(s0)`, advance 0: `held() === 1`, head g=1; `open()`, `settle()`: `held() === 0`, head g=2, s0 clean | PASS |
| X-H4 | same > deferredStore(head) | the chunk passes (`mem.writes` +1, a chunk key), `held() === 1`, head g=1; `open()`: last write is the head, g=2 | PASS |
| X-SW | same > A10e (e1) WITHOUT the switch | the v4 same-slot `EDITED79` send after the helper | `editedUnits=1`, `docCount=0` (unit 9 never indexed): confirms r4 S2 for unit 9 |
| X-A10 | A10 (i), (ii), (iii) | (i) exit keeps the used store and the next send reuses it; (ii) a same-text send at `W+N-1000` embeds 0 and leaves W unchanged, store resident at `+N-1000`; (iii) a held `countBlock` is called (2 calls) and the send is still pending at `W+2N`; after release `dense.state` `ready` | PASS (fix steps not run) |
| X-A10t | A10t | `W - tS = 12001` (W > tS); resident at `W+N-1` | PASS |
| X-A10b | A10b | helper, `deferredStore(chunks)`, `to(W+N+1)`, ANALOGUE attempt: `held() === 1`; same-slot `EDITED7` send: `rebuildCause` null, `lastJob.store === s0`, vectors 30, `ready`; `open()`, `settle()`: s0 live; `idle()`: `docCount(e2) === 0`, head g=2, s0 clean | PASS (final release not run) |
| X-A10b-switch | A10b-switch | `other W=1796780068596 CHAT W=1796780054595` (other's due is 14 001 ms later); ANALOGUE attempt held; CHAT `EDITED7` send: `chat-switch`, `lastJob.store === s0`, vectors 30, `ready`; `idle()`: 0 documents | PASS |
| X-A10c | A10c (DIAGNOSTIC ANALOGUE) | ANALOGUE attempt writes g=2; ANALOGUE accept; `EDITED7` send: vectors 30, `ready`; `idle()`: 0 documents | PASS |
| X-A10d | A10d | ANALOGUE attempt: chunk written, head held; `open()`: last write is the head | PASS (dispose spy not run) |
| X-A10e | A10e (e1) and (e2) | (e1) after A10b: `SWITCH`, `EDITED79`: `lastJob.store === s0`, `units()[9]` edited, `editedUnits() === 2`; `idle()`: `docCount === 1`, g=3; reload: 0. (e2) the same after the A10c analogue: g=3, reload 0 | PASS |
| X-A10e-switch | A10e-switch | after A10b-switch: `SWITCH`, `EDITED79`: same store, unit 9 edited; g=3; reload 0 | PASS |
| X-A10f | A10f (i)-(iii) | ANALOGUE attempt: hidden and hold write nothing and are remembered, visible or release writes g=2; with `failWrite` the head stays g=1 and s0 stays unpersisted, a later persist writes g=2 | PASS |
| X-A10g | A10g (diagnostic) | ANALOGUE attempt held at the head, kill: g=1, vectors 29; `idle()`: `docCount(e2) === 1`, g=2; reload: 0 | PASS; `head chunks=[1,3] folder=["/c1","/c2","/c3"]` (c2 is the orphan) |
| X-A10h | A10h (i), (ii) | (i) ANALOGUE attempt held at the head; `s0.set(unit(11))` moves W to now; `open()`: g=2 and s0 still unpersisted; ANALOGUE second attempt: g=3; reload with `EDITED7`: 0. (ii) a manual set at `W+N-1000` moves W there | PASS |
| X-A10i | A10i (ANALOGUE) | ANALOGUE attempt held; discard; CHAT send: s1 is new, vectors 30, `s1.persistedG === 1`; `open()`, `settle()` | PASS; `deletes=["/head","f8/c1","f8/c2"] head={"g":1,"chunks":[1]} s1.disposed=false s1.persistedG=1` |
| X-A10j | A10j (i), (ii) setup | (i) helper for `a`, `failWrite`; b: sa live; c: main disposes sa (old loop). (ii) gated store: a's send `building`, `sa.loaded === false`, manual row unpersisted; b, c: main disposes sa; after `open()` and R: a's folder holds unit 0 | `after c sa.disposed=true (main loop)`; `loadPersisted(a) kind=loaded rows=1 hasUnit0=true` |
| X-A10k | A10k | clean first session, hidden, `to(W+N+1)`: no list, read or write; main keeps the store | PASS |
| X-A10l | A10l setup | helper, `deferredStore(chunks)`, b, c, advance 0; K's `EDITED7` send | `main s0.disposed=true held=1`; `main K send vectors=29 rebuildCause=chat-switch sameStore=false` (red on main, as E1) |
| X-A10m | A10m (v5 form) | token, `SWITCH` (`chat-switch`), bad `EDITED7` send: `chat-switch`, `lastJob.store === s0`, unit 7 edited; 0 calls at `tS+11 999`, 1 call (1 text) at `tS+12 000`, pause until `tS+612 000`; after 2 s and a flush still 1 call, s0 clean; at `tS+N+1` no new write and (main) s0 live; after `PAUSE_AUTH_MS` | PASS; `calls after PAUSE_AUTH_MS=2 (fix expects 1) now-tS=1200001` |
| X-A10m2 | A10m second half (ANALOGUE) | ANALOGUE accept after a first session; `EDITED7`: vectors 29; `idle()`: `docCount(e2) === 1`, g=2 | PASS |
| X-E1 | `v5evict` > E1 | the row as written | FAIL `AssertionError: expected 29 to be 30` at the vectors assertion |
| X-E2 | `v5evict` > E2 | the row as written, including its F-SW and `docCount(e3) === 1` premises | FAIL `AssertionError: expected 2 to be 3` at `readHead().g` (the premises before it passed) |
| X-Ediag | `v5evict` > diagnostic | E1/E2 steps, logged | `s0.disposed=true s1===s0=false held=1 vectors=29 state=partial rebuildCause=chat-switch`; `docCount(e2)=1 head g=2 s1.persistedG=1 s1.unpersisted=true`; `EDITED79 editedUnits=2 sameStoreAsS1=true docCount(e3)=1 head g=2`; `reload docCount(e4)=1` |
| X-E2v4 | `v5evict` > E2 WITHOUT the switch | the v4 form of E2 | `editedUnits=1 docCount(e3)=0 head g=2`: the v4 E2 failed for the wrong reason, as r4 S2 said |
| X-C2 | `v5release` > C2 retimed | the C2 row with the dispose spy | FAIL (expected, see C2) `expected undefined to be 'derived/chromemory-vectors/7-f0e42d91...'`; log `atDispose=undefined`; the retimed existing assertions before it passed |
| X-C3 | `c3copy.test.ts` | `hybrid.test.ts` with the C3 edit (real `setTimeout(0)`, `flushVectorPersist()`, `setTimeout(0)` before `storeA.disposed`) | 30 passed, including "compatibility guard: a third chat disposes the oldest, and returning to it starts empty" |
| X-C5 | `c5copy.test.ts`; control `hicontrol.test.ts` | `hybridIndexer.test.ts` with the C5 edit, whole file; and the unchanged copy | 18 passed and 18 passed, including "guard: an auth body waits 600 s, a network body 60 s, and nothing is unhandled" |
| X-O | `v5outcome` > O1-O10, C4 | each O setup through `requestPersist`, its branch shown by I/O: O1 clean = no list; O2 not-loaded = no I/O, drained by a hold release to g=1; O3 hidden and hold remembered; O4 one warn, not remembered; O5 g=9 kept, no writes; O6 g=4, chunks [1]; O7 no I/O for each case; O8 no writes, files unchanged; O9 no I/O for lexical, unset page, no store and `MAX_DIM + 1`, and `[lists, reads, writes] = [1, 1, 0]` for the 1.1 MB key (row 12); O10 writes in order A chunk, A head, B chunk, B head, nothing for B while A is held; C4 no I/O after the conflict | 11 passed; `O9 huge: io=[1,1,0] warns=0`. `persistWithOutcome` and its kinds need the fix and were not run |
| X-WT | worktree checks | `git status --short`, `git diff --stat`, `git status --short --ignored -- src`, files under the worktree (outside `node_modules`) written in the last hour | status: the two untracked paths only; diff empty; nothing ignored under `src`; the only recent file is `Agents/stages/1632/PLAN.md` (10:14, before this run, not the designer's); after the last run, 0 of 6 419 files under `src` were written after the scratch directory was created (10:32; the newest `src` write is 08:58, the checkout) |

Not executed: every step marked "FIX-ONLY" above (the release itself, `denseStoreKeysForTests`, the dispose spies of A10d and A10i, every `persistWithOutcome` kind, the eviction retry counts of A10j and A10l), and all mutants.

## Existing-test sweep [v4]

Rule: under the plan a residency record exists only for a held key or a key in `denseStores`. A send whose chat has no dense store (lexical, shadow-mode, no embedder, no query) creates the record in `beginUse` and `endUse` deletes it through `arm` (no store), arming no timer. A store exists only after `fuseWithDense` reaches `denseStoreFor` (`shadow.ts:428`: hybrid retrieval, an inject send and an embedder, `shadow.ts:680-686,423-428`) or after `prefetchChroMemoryVectors` (`shadow.ts:216-230`). So a test reaches the new timer only if it builds a store, and is changed by it only if fake time advances N (600 000 ms) or more past the later of the last use and last write of a mapped store while no reset runs.

Queries (run on 2afae710e, Grep tool over `src`):
- Q1: test files importing `shadow.ts` or `denseIndexer.ts` (`chroMemory/shadow['"]|['"]\.\./shadow['"]|denseIndexer['"]`, glob `*.test.ts`): 18 files, all 18 listed below.
- Q2: `retrieval['"]?\s*:\s*['"]hybrid` over `src`: 12 files. Those not in Q1 (`settings.test.ts`, `vectorLifecycleHooks.test.ts`, `vectorPersist.test.ts`, `vectorPersistMeasure.test.ts`, `src/ts/drive/tests/rtb/vectorsSection.test.ts`, `rtb/vectorFixtures.ts`, `tests/denseFixtures.ts`) call no shadow entry point; the stage 1 and stage 4 rows cover them. Among send suites only `sendChatContextTrim.svelte.test.ts` sets hybrid retrieval, so it is the only send suite that can build a store through the production path.
- Q3: `getTimerCount|runAllTimers|runOnlyPendingTimers|clearAllTimers` over `src/ts/process`: 9 files. Only `chroMemory/tests/dense.test.ts` is in ChroMemory, and it uses no shadow entry point; the other 8 have 0 matches for `ltmEngine|ltmSettings|chroMemory`.
- Lore suites (`loreVectorFill`, `loreRemoteGate`, `loreRecall`) have fake-time spans over N but 0 references to the shadow entry points (they use `denseFixtures` embedders only), so they create no record.
- Completeness: COMPLETE for Q1 to Q3. [v5] UI suites outside Q1 and Q2 were not opened one by one. About 30 `DefaultChatScreen`/`ChatScreen` suites import `shadow.ts` transitively, and `DefaultChatScreen.svelte` calls `prefetchChroMemoryVectors` when a chat opens (`:144-154`). That prefetch builds a store only under hybrid retrieval (`shadow.ts:218`; the default is `lexical`, `settings.ts:42,45`), and a prefetch-only key arms no timer (Stage 2 `arm`). So these suites cannot reach the new timer (COMPLETE by rule, PARTIAL by file).

Spans are fake milliseconds from the last use or write of a mapped store to the end of the test, summed from the advances at the cited lines. P = passes.

| File:line | Test | Store mapped? | Longest span | main | fix | Note |
|---|---|---|---|---|---|---|
| `hybridIndexer.test.ts:87` | G-const | no | - | P | P | constant check |
| `hybridIndexer.test.ts:94` | quiet: 12 s after chat end | yes | 17 000 | P | P | |
| `hybridIndexer.test.ts:111` | no call while a chat is live | yes | 60 000 | P | P | |
| `hybridIndexer.test.ts:119` | quiet counts from chat end | yes | 42 000 | P | P | |
| `hybridIndexer.test.ts:133` | one embed token spans the run | yes | 13 000 | P | P | |
| `hybridIndexer.test.ts:155` | fully indexed reply embeds nothing | yes | 60 000 after the second send | P | P | |
| `hybridIndexer.test.ts:179` | prune | yes | 13 000 | P | P | |
| `hybridIndexer.test.ts:202` | chat during batch 1 holds batch 2 | yes | 84 000 | P | P | |
| `hybridIndexer.test.ts:219` | hidden page holds batch 2 | yes | 84 000 | P | P | 16 unpersisted rows, N not reached |
| `hybridIndexer.test.ts:233` | another chat's send stops chat A | yes (A; `other` has no embedder, so no store) | 72 000 | P | P | A stays mapped and not disposed |
| `hybridIndexer.test.ts:246` | discard disposes, next send re-embeds | yes | 25 000 | P | P | discard deletes the record |
| `hybridIndexer.test.ts:266` (auth half) | G-idx-err | yes | 612 000 | P | F unchanged; P as C5 | C5 |
| `hybridIndexer.test.ts:276` (network half) | G-idx-err | yes, after a reset | 72 000 | P | P | reset clears residency |
| `hybridIndexer.test.ts:290` | hung batch abandoned | yes | 60 000 after the second send | P | P | |
| `hybridIndexer.test.ts:308` | batch settling at 29.999 s | yes | 42 000 | P | P | |
| `hybridIndexer.test.ts:323` (2 cases) | late result discarded | yes | 60 000 after the second send | P | P | |
| `hybridIndexer.test.ts:341` | two hangs hold the indexer | yes | 198 000 | P | P | |
| `hybridIndexer.test.ts:356` | send never waits for the indexer | yes | 12 000 | P | P | |
| `hybrid.test.ts:151` | R3 hung query (fake timers) | yes | 60 000 after the third send, then 1 500 | P | P | |
| `hybrid.test.ts:267` | G-ticks, lexical send in 58 microtask turns | no | - | P | P only if `beginUse`/`endUse` add no await | Stage 2 constraint |
| `hybrid.test.ts:276` | G-shadow (fake timers) | no (shadow send, no factory call) | 60 000 | P | P | |
| `hybrid.test.ts:374`, `:386` | G-ping A-B-A | yes, two keys under the cap | real ms | P | P | |
| `hybrid.test.ts:398` | third chat disposes the oldest | yes | real ms | P | P as C3 | C3 |
| `hybrid.test.ts:410` | discard disposes the store | yes | real ms | P | P | |
| `hybrid.test.ts` other tests (`:72`, `:84`, `:96`, `:110`, `:117`, `:129`, `:136`, `:189`, `:199`, `:208`, `:232`, `:298`, `:317`, `:335`, `:349`, `:362`, `:428`) | real timers | some | real ms | P | P | a pending real N timer is cleared by `beforeEach` reset (`:22`) |
| `vectorPersistLifecycle.test.ts:122`, `:148` | R1 reload, model change | yes | 14 000 per session | P | P | resets between sessions |
| `vectorPersistLifecycle.test.ts:166` | gated read | yes | about 28 000 | P | P | |
| `vectorPersistLifecycle.test.ts:181` | in-time and late load | yes | about 1 000 | P | P | |
| `vectorPersistLifecycle.test.ts:209` | discard while the send waits | yes; the discard lands while the send holds the key | 1 100 | P | P with the v4 `endUse` | kills M34 |
| `vectorPersistLifecycle.test.ts:227` | foreign owner head | yes | 14 000 | P | P | |
| `vectorPersistLifecycle.test.ts:240` | read that never settles | yes | about 38 000 | P | P | |
| `vectorPersistLifecycle.test.ts:265` | discard mid-batch | yes | 13 100 | P | P | |
| `vectorPersistLifecycle.test.ts:285` | in-memory cap | yes | 0 | P | P as C2 | C2 |
| `vectorPersistLifecycle.test.ts:301`, `:314` | hidden page | yes | about 50 000 | P | P | |
| `vectorPersistLifecycle.test.ts:342`, `:355`, `:366` | engine off, discard, second chat | yes | 14 000 | P | P | |
| `vectorPersistLifecycle.test.ts:378` | live chat holds the indexer | yes | 60 000 | P | P | |
| `vectorPrefetch.test.ts:65` to `:110` (7 tests) | prefetch | yes (prefetch, then used) | at most about 3 300 | P | P | `:110` is M12's guard; `:100` deletes the prefetch record |
| `keywordQuery.test.ts:90` | vector query uses the newest message | yes (`directIndexer`) | real ms | P | P | reset in `beforeEach` (`:19`) |
| `keywordQuery.test.ts` other tests | lexical | no | - | P | P | |
| `shadow.test.ts`, `inject.test.ts`, `injectSubscriber.test.ts` | engine core and inject | no (no embedder) | - | P | P | no-store rule |
| `recallFloor.test.ts` | `packForRoom` only | no | - | P | P | |
| `src/lib/Others/ChroMemoryModal.svelte.test.ts` | real `discardChroMemoryIndex` in a spy (`:45-47`) | no | - | P | P | discard with no record is a no-op on the residency map |
| `src/lib/Others/ChroMemoryModal.parts.svelte.test.ts` | type import only | no | - | P | P | |
| `src/ts/process/tests/slashS3a.failure.test.ts`, `slashS3a.shortcuts.test.ts` | shadow mocked whole | no | - | P | P | |
| `slashS3b.composer.svelte.test.ts`, `slashS5.composer.svelte.test.ts`, `slashS5.trigger.svelte.test.ts` | actual shadow, discard mocked; no hybrid retrieval (Q2) | no | - | P | P | no-store rule |
| `sendChatLoreRecall.svelte.test.ts` | no hybrid retrieval (Q2); its 13 000 ms fake spans are lore-only | no | - | P | P | no-store rule |
| `sendChatContextTrim.svelte.test.ts:1839` | G-send, one hybrid send | yes (production path) | real ms | P | P | reset at each `sendWith` (`:1802`); pending real timer is the v3 Risks item |
| `vectorPersist.test.ts`, `vectorPersistMeasure.test.ts`, `vectorLifecycleHooks.test.ts`, `src/ts/drive/tests/rtb/vectorsSection.test.ts` (via `rtb/vectorFixtures.ts`) | `requestPersist` callers | no shadow | - | P | P | stage 1 keeps `requestPersist`'s boolean and remember rule (C4) |
| `dense.test.ts` | `DenseStore` unit tests | no shadow | - | P | P | stage 4 adds two members only |

## Residency dependents [v4]

Every non-test reader of store residency (`denseStores`, `slot.dense`, `.disposed` of a `DenseStore`, `isLive`, `liveSegs`), from a grep of `\.disposed|denseStores|\.dense\b|isLive|liveSegs\(` over `src` excluding `tests` (ChroMemory hits only; the other hits are unrelated classes), plus the one test-side reader. "After a release" means after an accept: key out of `denseStores` and `prefetchOnly`, `slot.dense` null when it was this store, store disposed, record deleted.

| Reader | What it reads | Effect after a release | Covered by |
|---|---|---|---|
| `shadow.ts:183-193` `denseStoreFor` | `denseStores.get` for reuse | key absent: a new store, `startVectorLoad` reads the folder | A10c, A10m |
| `shadow.ts:194-203` eviction loop (stage 3 replaces it) | map size | a released key no longer counts toward the cap | A10j, A10l, C2, C3 |
| `shadow.ts:222` prefetch | `denseStores.has` | key absent: reopening the chat prefetches again and reads the folder | existing prefetch suite; no new row |
| `shadow.ts:236-241` `releaseChroMemoryPrefetch` | `prefetchOnly`, `denseStores` | accept already deleted both, so a later chat exit returns at `:236` (no second dispose) | A10 (i) |
| `shadow.ts:428` `s.dense ??=` | `slot.dense` | null: the next send builds a new store; it waits up to `DENSE_LOAD_WAIT_MS` and goes out on the keyword order if the read is slower (`:431-432`) | A10c, A10m; Risks |
| `shadow.ts:433-436` disposed store gives `building` | `store.disposed` of the send's store | an accept never runs while a send holds the key, so a release cannot reach this branch; only a discard, a test reset or the old eviction loop can | `vectorPersistLifecycle.test.ts:209`, A10b |
| `shadow.ts:738` `isLive` | `slot === s`, `s.dense === store`, `!store.disposed` | false: the indexer drops the job at its next tick or loop pass | A10m (M33), C5 |
| `shadow.ts:767-771` `discardChroMemoryIndex` | `denseStores.get` | store absent: only the folder delete and the notice run | `hybrid.test.ts:410` (store present form) |
| `shadow.ts:783-784` test reset | `denseStores` | nothing to dispose for a released key | - |
| `denseIndexer.ts:94` `tick` | `job.isLive()` | job dropped (unfinished-indexing cases 1 to 3) | A10m |
| `denseIndexer.ts:164` loop | `j.isLive()` | job dropped between batches | by reasoning; `hybridIndexer.test.ts:233` is the slot-switch form |
| `denseIndexer.ts:194` batch write | `store.disposed` | a batch in flight at the release is discarded (case 4) | by reasoning; `hybridIndexer.test.ts:246` is the discard form |
| `denseIndexer.ts:206` exit persist | `started.store.disposed` | skipped; nothing is lost, because accept needs `written` or `nothing-to-write` with no later `set` (`writeCount`) | [v5] by reasoning (the `writeCount` accept check, M22). A10h (i) covers a `set` during a held release, not this exit persist |
| `vectorPersist.ts:513-523` `liveSegs` | `tracked` stores not disposed | the folder loses `evictOverCap` protection | Risks (persisted GC exposure) |
| `vectorPersist.ts:527` `resetLiveMarks` | live tracked stores | a discard after a release resets no store | A10i (the held-release form) |
| `vectorPersist.ts:533` `runPersist` | `source.disposed` with `given === null` | a remembered op of a released store is a no-op (row 3) | O7 |
| `vectorPersist.ts:635` `loadVectors` finally | `source.disposed` | a clean not-loaded store released during its read queues no persist | Stage 2 `not-loaded` paragraph |
| `dense.ts:148` `set` | `this.disposed` | a late batch result is a no-op | case 4 |
| `dense.ts:195` `importLoaded` | `this.disposed` | a late read imports nothing | `vectorPrefetch.test.ts:100` (prefetch form) |
| `tests/denseFixtures.ts:88` `directIndexer` | `job.isLive()` | test-side; the suites using it never reach N (sweep) | sweep |

## Mutants to kill [v4] [v5]

Each breaks one rule; "must fail" names the test.

- M12: chat exit (`releaseChroMemoryPrefetch`) releases used stores. Must fail: A10 (i), `vectorPrefetch.test.ts` "guard: a prefetch a send already used survives the chat's release".
- M13: at the fire, today's queue-dispose-delete without await. Must fail: A10d, A10b, [v5] C2 (with stage 3: its dispose spy sees no head write, as main does, X-C2).
- M14: `endUse` does not update `lastUse`. Must fail: A10 (ii).
- M15: `beginUse` keeps the timer, and both the fire and the accept check ignore `holds`. Must fail: A10 (iii).
- M17a: no `epoch++` in `beginUse`, and the accept check ignores `holds`. Must fail: A10b, A10e (e1) at its not-disposed step.
- M17b: `denseStoreFor` builds a fresh store when the key's attempt is in flight. Must fail: A10b-switch, A10e-switch (and E1/E2).
- M18a: the accept rule accepts `not-persisted: gated`. Must fail: A10f (i).
- M18b: the adapter maps deferred to `written` (or `persistWithOutcome` reports it so). Must fail: O2, O3, A10f (i).
- M19: dispose before `persistWithOutcome`. Must fail: A10c.
- M20: `denseStores.delete` before the await. Must fail: A10d, A10b, A10b-switch.
- M21: `slot.dense` not cleared on accept. Must fail: A10c, A10e (e2).
- M22: no post-outcome `writeCount` check. Must fail: A10h (i) at "resident".
- M23: due ignores `lastWriteAt`. Must fail: A10h (ii), A10t.
- M24: the `requestPersist` adapter remembers conflicts. Must fail: C4.
- M25: the `not-persisted` continuation of an evicting attempt starts the next attempt at once without a timer (the round 1 design). Must fail: A10j (i) (list count above `L+1`) and (ii) (hang). Microtask-only spins block vitest's own test timeout, so the mutant run needs an external wall-clock limit (the mutant script's process timeout, for example 120 s). A hang or vitest's fake-timer loop-limit error is an acceptable kill.
- M26: the fire re-arms a full N from the fire. Must fail: A10t.
- M27: the clean path ignores seq-0 rows (always releases without a persist). Must fail: A10c, A10f (i).
- M28: the clean path is removed (every attempt persists). Must fail: A10k.
- M29: `beginUse` does not clear `evict`. Must fail: A10l.
- M30: the accept rule accepts `not-persisted: failed` ("accept otherwise"). Must fail: A10f (iii).
- M32: `persistWithOutcome` calls `runPersist` directly instead of enqueueing on the chain. Must fail: O10.
- [v4] M33: the clean-path accept neither disposes the store nor clears `slot.dense` (it still deletes the key). The indexer job stays live and the pause end embeds again. Must fail: A10m (first at `s0.disposed` after `to(tS+N+1)`; `bad.calls.length === 1` after the `PAUSE_AUTH_MS` advance also fails, with 2 calls at tS + 612 000), A10k (`disposed`). [v5] A10m's premises now hold on main (X-A10m: the edited unit reaches the index, the embed is at tS + 12 000, and main reaches 2 calls), so the A10m kill no longer waits on a fixture repair.
- [v4] M34: `endUse` looks its record up by key with a non-null assertion (`residency.get(key)!.holds--`) instead of using the record `beginUse` returned. A discard during the held send leaves no record, so the core's `finally` throws, the core rejects, and `runChroMemorySafely`'s catch publishes a blank trace whose `dense` is null. Must fail: `vectorPersistLifecycle.test.ts:209` "guard: a chat discarded while the send waits is served nothing" at `expect(trace.dense?.state).toBe('building')` (received undefined).

## Risks and trade-offs [v4]

- Over-cap memory while an evicted store's persist is gated or failing: the map holds more than `DENSE_CHAT_CAP` stores until the persist writes.
- Eviction under a permanent conflict (foreign head at `:553`, generation at `:555`, head-moved at `:576`, which becomes `:555` next time) never resolves inside a page. `persistedG` changes only on this store's own write (`:581`) or `resetPersistMarks`. Such a store stays mapped over the cap for the page's life, with one folder list and one head read every 30 s. Main instead drops it (its vectors could not be written either). Reaching this needs a second writer (two clients of one Node server) or a newer-version head; both are rare in this fork. The behaviour follows I-8 ("a gated or failed persist leaves the store resident") and MC-9861's conflict sentence.
- `DENSE_EVICT_RETRY_MS = 30 s` is a designer constant, not a product ruling. A failing evicted store costs one list, one head read and one write per 30 s. While gated or not loaded, an attempt does no store I/O (`vectorPersist.ts:534-537`).
- Lexical and shadow-mode sends also hold the key: `beginUse` wraps all of `runChroMemoryCore`. A chat switched to lexical retrieval keeps its old hybrid store until N after its last send. That is no worse than main.
- Persisted GC exposure: `liveSegs()` skips disposed stores (`vectorPersist.ts:513-523`). After a release, the chat's folder is no longer protected from `evictOverCap` (`FOLDER_CAP = 8`, oldest `at` first, `:356-366`). On main it stays protected until two other chats push the store out. Under T8 it is unprotected N after idle even while the user stays in the chat, and an eviction then costs a full re-embed on return. No memory state is left inconsistent.
- One list and one head read per persist-path attempt; a clean release does no I/O.
- Hidden-page timer throttling in the WebView may delay a release; it never makes one early.
- [v4] A release ends any unfinished indexing of that chat. The indexer's job is live only while `slot === s && s.dense === store && !store.disposed` (`shadow.ts:738`); the accept clears `slot.dense` and disposes, so the job is dropped at its next tick (`denseIndexer.ts:94-96`) or loop pass (`:164-166`). The cases, all with the release firing N after the last use or write:
  1. Auth pause of `PAUSE_AUTH_MS` = 600 s (`dense.ts:19,371`): an embed that failed 12 s after the send pauses until about send + 612 s, after the release at send + 600 s. The resume never runs for that job (C5, A10m).
  2. Repeated 60 s error pauses (`dense.ts:21`) from a provider that stays down for N idle minutes: no `set` happens, so `lastWriteAt` does not move and the release fires; the job drops at its next pause tick. Side effect: a failing provider is no longer retried for the page's life on an idle chat.
  3. A job waiting for an event (`plan()` returns null, `denseIndexer.ts:82-89`): for example the page went hidden before the 12 s quiet ended (send, read, switch apps). A clean store is released on the hidden page if its timer runs (A10k), and the job drops when the page is visible again. A store with unpersisted rows stays resident while hidden (the persist is gated, R5).
  4. One batch in flight at the release (a retry that started just before N): its result is discarded (`denseIndexer.ts:194`), at most `DENSE_BATCH` = 16 units (`dense.ts:15`), which the next run embeds again.
  - No stored vector is lost in any case: the clean path needs `!hasUnpersisted()`, a store with unwritten rows is released only after `written` or `nothing-to-write` with no `set` since the snapshot (`writeCount`), and otherwise stays resident. The next send of the chat builds a store, loads the folder and hands the indexer a new job (`shadow.ts:428,723-739`). The cost: the first send after the release ranks without the units not yet embedded, and case 4 pays one batch twice. MC-9723 accepts that a later return pays the first-send cost again, and MC-9861 accepts a harsher re-embed cost for releases, so no new maintainer question arises (advisor Q2). The PR body states this consequence.
- [v4] A release while the chat stays open is not followed by a prefetch: the prefetch effect runs when the chat opens or its retrieval settings change (`src/lib/ChatScreens/DefaultChatScreen.svelte:142-154`). The next send then waits up to `DENSE_LOAD_WAIT_MS` (1 s) for the read and goes out on the keyword order if the read is slower (`shadow.ts:431-432`). That is MC-9723's first-send cost.
- The hot path of `denseStoreFor` changes (stage 3).
- Eviction is one macrotask late (`setTimeout(0)`), so two existing synchronous assertions are retimed (C2, C3).
- Pending real timers: a suite that builds a store with real timers may leave one pending N timer per mapped key until a reset clears it. Store-building suites reset at chosen points:
  - `hybrid`, `hybridIndexer`, `keywordQuery`, `vectorPersistLifecycle` and `vectorPrefetch` in `beforeEach`;
  - `sendChatContextTrim` and `sendChatLoreRecall` inside their tests.
  - `injectSubscriber.test.ts` never resets, but it has no embedder, so it builds no store and arms no timer.
  - The implementer confirms that the changed and C1 suites exit without delay.
- The model reply's duration is not counted as use (Timeline); this is within MC-9723's reading.

## Device row (Note 9, synthetic data, owed by the PR's session, MC-2713)

1. Open a hybrid chat of about 30+ dropped units and send. Wait until the indexer has finished (trace `dense.state === 'ready'`, vectors equal to units). Record renderer PSS.
2. Leave the chat (Home). PSS is unchanged: the used store is kept on exit (R1).
3. Stay visible and idle for N + 1 min. Record PSS again. Expected drop is about 85 MiB (soft bar).
4. Return and send. Record the first-send vector reload (expected about 0.8-1.0 s, n=1 basis). Trace vectors equal units, and nothing is re-embedded.
5. Return within N instead: there is no reload (no load measure) and vectors are present.
6. Hidden page: a clean store is released after N in the background if the WebView runs the timer; record whether it did. A store with unpersisted rows (background before the indexer finishes) waits for visible.

## Premises [v4]

| # | Premise | Status |
|---|---|---|
| P1 | `denseStoreFor` reuse, insert and eviction loop (`shadow.ts:182-205`); `prefetchOnly`, the prefetch early return on `has` (`:222`), the exit release (`:233-245`) | REOPENED |
| P2 | `runChroMemoryCore` (`:373-394`); `fuseWithDense` `s.dense ??=` and the disposed-to-`building` path (`:428-436`); `raceTimeout(QUERY_TIMEOUT_MS)` (`:450`); slot reuse (`:488-497`); `packForRoom` with `countBlock` (`:579-587`); `runChroMemorySafely` and `scheduleDense` after core (`:670-743`); discard and reset (`:764-792`) | REOPENED |
| P3 | Production callers: `index.svelte.ts:2530`, `DefaultChatScreen.svelte:152-153`, discard at `index-tab.svelte:50` and `commandShortcuts.ts:238` | INHERITED FROM SIZING (confirmed by Gate 1 round 1 grep) |
| P4 | `runPersist` branches, `openGate`, `enqueue` remember and catch, `drainRemembered`, `holdVectorPersist`, `liveSegs`, `requestPersist`, `loadVectors` `finally` (`vectorPersist.ts:356-718`) | REOPENED |
| P5 | Constants (`dense.ts:11-29`); `set`, `snapshot`, `hasUnpersisted`, `importLoaded` on disposed, `dispose` (`dense.ts:147-242`); `encodeChunk` puts keys in the JSON header (`vectorPersist.ts:199-209`) | REOPENED |
| P6 | Indexer quiet; batches a macrotask apart; persist at every exit (`denseIndexer.ts:37-44,151-215`) | REOPENED |
| P7 | Lifecycle fixture, `gatedStore`, `idle()`, fake `Date`, cap guard (`vectorPersistLifecycle.test.ts:1-119,284-297`); `memoryByteStore.ts` records `reads`, `lists`, `writes`, with `failWrite`/`failRead` | REOPENED |
| P8 | `hybrid.test.ts:56-69,398-408` (real timers, synchronous dispose assertion); `persistTargetOf` (`src/ts/chatDraftsModel.ts:186-188`) | REOPENED |
| P9 | G21 and head-moved shapes (`vectorPersist.test.ts:480-511`); G7 newer head (`:365-370`); `vectorPrefetch.test.ts:110-119` | REOPENED |
| P10 | Suites calling the shadow entry points and their resets (grep: 12 files) | REOPENED |
| P11 | I-8, A10-A10g, fixture paragraph, M-list, R-10, LRU scope item (`Agents/stages/1619/PLAN.md:121-125,145-155,168,217`); N-1 (`Agents/stages/1619/STAGE_HANDOFF.md:53`) | REOPENED |
| P12 | MC-9723 (`Agents/mc/1619.md:19-23`), MC-9860 and MC-9861 (`Agents/mc/1619-t8.md`) | REOPENED |
| P13 | 85 MiB per store, 0.8-1.0 s reload (n=1); `getAppStore()` rejection kept for the page's life (`appStore.ts:95-110`) | INHERITED FROM SIZING |
| P14 [v4] | Indexer job life: `tick` and `run` drop a job whose `isLive()` is false (`denseIndexer.ts:91-107,151-215`); `plan()` waits for the pause end or an event (`:82-89`); `scheduleDenseIndexing` replaces the job and clears the pending tick (`:221-229`); `quietSince` survives a `drop` (`:20-44,64-71`); pause set at the failure time, cleared at `until` (`dense.ts:360-372`) | REOPENED (whole file read) |
| P15 [v4] | `hybridIndexer.test.ts` (whole): no chat token in `send` (`:72-80`), beforeEach reset (`:12-18`), G-idx-err timing (`:265-287`), every advance used in the sweep | REOPENED |
| P16 [v4] | Sweep sources: `hybrid.test.ts` (`:1-70`, `:83-456`), `vectorPersistLifecycle.test.ts:60-389`, `vectorPrefetch.test.ts:1-121`, `keywordQuery.test.ts` (grep), `sendChatContextTrim.svelte.test.ts:1795-1849`, `sendChatLoreRecall.svelte.test.ts` (grep), the slash and modal suites (grep of their `vi.mock` of `shadow`), `denseFixtures.ts:45-119`; `blankTrace` sets `dense: null` (`shadow.ts:269-294`) | REOPENED |
| P17 [v4] | Prefetch runs on chat open and settings change only (`DefaultChatScreen.svelte:142-154`) | REOPENED |
| P18 [v5] | `ChatUnitIndex.reconcile` keeps held units for known record keys, so an edit with unchanged `raws` changes the indexed text only on a fresh index (`chatIndex.ts:37-45,76-114`); the slot is replaced only on another chat key (`shadow.ts:488-497`); a send without an embedder builds no store and schedules no job (`shadow.ts:423-428,723`); `lastJob` and `rebuildCause` as asserted (`shadow.ts:500-503`) | REOPENED and EXECUTED (X-SW, X-H1, X-E2v4) |
| P19 [v5] | Harness: `memoryByteStore.ts` (`failWrite` throws before storing; `lists`, `reads`, `writes`, `deletes` recorded), `deps` spreads `over` last (`denseFixtures.ts:108-113`), `vectorPersist.ts` `openGate`/`enqueue`/`runPersist`/`requestPersist`/`loadVectors` (`:420-638`), `DenseStore.set`/`snapshot`/`hasUnpersisted`/`dispose` (`dense.ts:147-242`), `denseIndexer.ts` (whole) | REOPENED and EXECUTED (Executed premises) |

## Open items [v4]

- No maintainer question is open (MC-9860, MC-9861; advisor Q2: the unfinished-indexing consequence follows from MC-9723 and MC-9861 and is disclosed in Risks and the PR body).
- The session writes an MC-091 entry for the eviction fold in `Agents/mc/1632.md` after E1 or E2 is shown red on main.
- [v4] Implementer pre-check before any code, on the scratch copy of 2afae710e: E1/E2 (demonstration rule) and C5. If C5 fails on main, return to the designer with the output; do not retime by hand.
- [v5] The pre-check runs the helper checks (X-H1 to X-H4) first. They must pass on main; a failing helper goes back to the designer and is not a non-reproduction. Then E1/E2, then C5 and C3. The designer's scratch run (Executed premises) shows E1, E2, C3, C5 and the helpers behaving as designed on 2afae710e. It is the designer's own run, so the Gate 1 reviewer or the implementer's in-place run is the independent check; `v5scratch/` holds a reference implementation that can be reused.
- Survey: none.

## Finding dispositions [v4] [v5]

Round 4 (`gate1-r4.md`) [v5]:

| Finding | Disposition | Where |
|---|---|---|
| S1 (A10m's failing embedder is never called: the same-slot edit never reaches the index) | ADDRESSED. A10m now sends `SWITCH` after taking the token and before the bad send, as the reviewer ran it. It asserts the premises (`chat-switch`, `lastJob.store === s0`, unit 7 edited) and the exact embed and pause instants. Executed on main: every premise holds, 1 call at tS + 12 000, pause until tS + 612 000, and main's 2 calls by tS + 1 200 001, which is the behaviour M33 must not restore (X-A10m) | Fixture rule F-SW, A10m, M33, X-A10m |
| S2 (`residentWithUnpersisted` fails at step 5; same-slot `EDITED79` sends; E1/E2 and stage 3 at risk) | ADDRESSED. Required 1: fixture rule F-SW, with sources. Required 2: the helper sends `SWITCH` before its edit, and so do every `EDITED79` send (A10e e1/e2, A10e-switch, E2). Required 3: each such send asserts `chat-switch`, the edited unit text and the store identity; the helper also asserts the one warn and `!s0.disposed`. Required 4: the pre-check runs the helpers first, and a failing helper goes back to the designer (demonstration rule, Open items). Executed: the helper passes for `CHAT` and `a` (X-H1, X-H2); E1 and E2 fail on main with the intended messages (X-E1, X-E2); E2's new `docCount(e3) === 1` premise rules out the "nothing embedded" path the reviewer named (X-E2v4 shows it) | Fixture helpers, A10e, A10e-switch, E1, E2, demonstration rule, Open items, Executed premises |
| E1 (sweep: UI suites "no shadow import") | ADDRESSED with the reviewer's wording: transitive import and prefetch on open, but a prefetch needs hybrid retrieval and a prefetch-only key arms no timer | Existing-test sweep, completeness line |
| E2 (`denseIndexer.ts:206` "covered by A10h (i)") | ADDRESSED: "by reasoning (the `writeCount` accept check, M22)" | Residency dependents |
| Process change ("Simpler path") | ADOPTED for this revision. Every helper and every main-runnable row step was executed, with file, command and output recorded. Running them found one more plan defect, corrected here: C2's new spy assertion fails on main, so C2 is no longer a pure compatibility guard (X-C2). It also found two main behaviours now stated in their rows: A10j (ii)'s end state holds on main too, and A10l is red on main | Executed premises, C2, A10j, A10l |

Round 3 (`gate1-r3.md`):

| Finding | Disposition | Where |
|---|---|---|
| S1 (G-idx-err fails under the mechanism; C1 claim false; Expected files; Risks misdescribed) | ADDRESSED. Required 1: C5 changed-guard row (second send at mid-pause, t0 + 312 000; no shared timer instant), `hybridIndexer.test.ts` under Expected files. Required 2: Risks line replaced by the four unfinished-indexing cases and the no-loss statement; new guard A10m and mutant M33 pin the behaviour. Required 3: per-test Existing-test sweep replaces C1's blanket claim; no other existing test spans N or more with a store mapped (the next largest is 198 000 ms, `hybridIndexer.test.ts:341`); one further constraint found (G-ticks, no await in `beginUse`/`endUse`) | C5, A10m, M33, Risks, Existing-test sweep, Residency dependents |
| E1 (`endUse` after a discard) | ADDRESSED. `beginUse` returns its record; `endUse(key, rec)` never throws and arms only the current record. M34 is killed by the existing guard `vectorPersistLifecycle.test.ts:209`, which reaches exactly this window | Stage 2, M34, sweep row `:209` |
| E2 (A10j (ii) wording; A10i `tS1`) | ADDRESSED. A10j (ii) says "a's folder holds unit 0's row (`loadPersisted` for chat a returns it)"; A10i defines `tS1 = Date.now()` right after s1's send returns | A10i, A10j |

Designer note on A10m (self): the advisor's A10m sketch sent `EDITED7` with the failing embedder and then ran `idle()`. In that order the indexer embeds at once (its `quietSince` survives from the first session, `denseIndexer.ts:37-44,64-71`), so the auth pause would end at tS + 600 000, the same fake instant as the release, and the pass would depend on timer creation order (the trap r3 named). A10m therefore holds a chat token across the send and ends it at tS, so the embed is at tS + 12 000 and the pause end at tS + 612 000, 12 s after the release. Mechanism and intent are as the advisor directed.

No rewrite alternative: round 3's "Simpler path" found none, and the advisor kept the v3 mechanism.

## Revision v3

| Round | Finding | Disposition | Where in this file |
|---|---|---|---|
| r1 | S1 unbounded eviction restart | ADDRESSED (accepted in r2) | Stage 2 "no loop", Stage 3, A10j, M25 |
| r1 | S2 release at about 2N | ADDRESSED (accepted in r2) | Stage 2 `arm` due, Timeline, A10t, M23, M26 |
| r1 | S3 M17b, M24, new-slot path | ADDRESSED (accepted in r2) | A10b-switch, A10e-switch, C4, M17b, M24; M20 does not name A10e |
| r1 | E1 record lifecycle | ADDRESSED (accepted in r2) | Stage 2 record rules, `fire` identity check, discard and prefetch cleanup |
| r1 | E2 rulings and transparent cases | ADDRESSED (accepted in r2) | Maintainer rulings, Invariants (MC-9861 cases), O9 |
| r2 | S1 plan referred to a lost file | ADDRESSED: one self-contained file with R1-R8, the stage 1 type and the 15-branch mapping, the fixture helpers, O1-O10, E1/E2 steps with expected text, A10g, risks, device row, premises | whole file |
| r2 | S1 sub-item: test paths | ADDRESSED: full `src/ts/process/memory/chroMemory/tests/` paths | Expected files |
| r2 | E1 `failed` vs "accept otherwise" | ADDRESSED: three kinds only, `failed` is a `not-persisted` reason; positive accept rule; M30 | Stage 1 type, Stage 2 `attempt`, M30, A10f (iii) |
| r2 | E2 eviction under permanent conflict | ADDRESSED: named in Risks; the 30 s retry is kept | Risks |
| r2 | E3 lexical sends hold the key | ADDRESSED: named in Risks; mechanism unchanged | Risks |
| r2 | E4 M25 wording and timeout | ADDRESSED: M25 restated as the immediate-restart continuation; external wall-clock limit | M25 |
| r2 | E5 C3 order and reset claim | ADDRESSED: macrotask, flush, macrotask; exact reset list | C3, Risks |
| r2 | E6 persisted GC exposure | ADDRESSED: named in Risks | Risks |
| self | M17a's A10e (e1) kill rested on a step e1 did not state | CORRECTED: e1 now asserts "s0 not disposed" after `open()`; its g=3 part is the I-8 (c) check, which M21 breaks through e2 | A10e, M17a, M21 |
| self | M18 joined two rules | SPLIT into M18a (accept gated) and M18b (adapter maps deferred to written) | Mutants |
| self | F-1c chain order had no killing test | ADDED O10 and M32 | O10, M32 |
| self | A10(iii) held `embedQuery` in an earlier draft, but `raceTimeout` (1.5 s) ends the send | `countBlock` is held instead | A10 |

No rewrite alternative: neither verdict's "Simpler path" substantiates a structural cause, and round 2 found none.

Artifacts: this file only (`C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/PLAN.md`). No repository writes and no scratch code.
