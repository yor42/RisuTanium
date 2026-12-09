[REJECT]

# Gate 1 round 3: #1632 (T8 of #1619) ChroMemory used-store release after idle

Reviewer: opus-reviewer (fresh and independent; not the designer, not the round 1 or round 2 reviewer instance). Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8` at 2afae710e. `git status --short` shows only untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`. Plan reviewed: `Agents/stages/1632/PLAN.md` v3. It is byte-identical to `%TEMP%/risu-b715/1632/PLAN.md` and `PLAN-v3.md` (SHA-256 474432EC...0C7C).

Changed critical contract: the persisted-vector write lifecycle. That is the order of the release persist against dispose, key removal from `denseStores`, and the next read or write of the same chat.

## Summary

- v3 is self-contained. It closes round 2's S1: the fixture helpers, O1-O10, the E1/E2 steps with their expected text, A10g, the stage 1 type and mapping, R1-R8, risks, device row and premises are all present. It also closes round 2's E1-E6 and keeps the round 1 closures.
- Against the source, the mechanism still closes F-1 (a), (b), (c) and (e), and states (d) as a limitation. The N-1 mapping of all 15 `runPersist` branches is correct. Retries are bounded and start only from timers. Every mutant names a test that kills it, as far as I could trace by reasoning.
- One SUBSTANTIVE defect remains, in the test plan, not the mechanism. The existing guard `hybridIndexer.test.ts` "G-idx-err ... an auth body waits 600 s" fails under the designed mechanism. Yet the plan lists it under C1 as "passes before and after", and Expected files says "No other file". The cause: N (10 min, MC-9860) equals `PAUSE_AUTH_MS`, so the idle release drops the store, and with it the indexer job, before the auth pause ends. The plan's Risks line about this case misdescribes the effect.
- The fix is a plan row (a retimed or rewritten guard, plus a Risks sentence). The mechanism needs no change.
- Escalation note: this is the third consecutive round with a SUBSTANTIVE [REJECT] (r1, r2, r3). By AGENTS.md, a fourth revision needs advisor escalation first. The remaining defect is narrow and document-level.

## Findings

### S1 SUBSTANTIVE (fix-in-this-PR: a red CI test on an existing guard is a failed acceptance row; plan-level: yes, Required tests C1, Expected files, Risks)

The guard, at `src/ts/process/memory/chroMemory/tests/hybridIndexer.test.ts:266-286`:
- `send(auth.embedder)` at fake time t0.
- Advance `DENSE_IDLE_MS`. The first embed call rejects with an auth body, so `pauseDenseAfter` sets the pause to end at about t0 + 12 000 + 600 000.
- Advance `PAUSE_AUTH_MS - 1` and expect 1 call. Advance 1 and expect 2 calls.

Under the plan (REASONING; no implementation exists):
1. `endUse` runs in the core's `finally` at t0 (fake `Date` does not move inside the send). It sets `lastUse = t0` and arms the timer for t0 + N, with N = 600 000. The embed failed, so nothing was written: `lastWriteAt = 0` and the store is clean.
2. At t0 + 600 000, inside the `PAUSE_AUTH_MS - 1` advance, `fire` runs. The key is not held, not prefetch-only and not evicting, so `attempt` takes the clean path (`!hasUnpersisted()`). Accept runs: `denseStores.delete`, `slot.dense = null`, `dispose`.
3. The indexer's pause tick is due at about t0 + 612 000 (`denseIndexer.ts:85,106`). There, `tick` sees `job.isLive()` false (`shadow.ts:738`: `s.dense === store` fails), and `drop()` runs (`denseIndexer.ts:94-96`).
4. `auth.calls` stays at 1, so `expect(auth.calls).toHaveLength(2)` fails.

The same reasoning holds whether or not the chat has a persist target, because the clean path does not check persistability.

Problems in the plan:
- C1 includes `hybrid*.test.ts` as compatibility guards that "pass before and after". That claim is false for this test.
- Expected files says "No other file", but `hybridIndexer.test.ts` must change.
- Risks says "A batch embedded after the release is discarded ... e.g. a run resuming after a 10 min auth pause". That misstates the effect. Nothing is embedded and discarded. Once the release clears `slot.dense`, the job is dropped at its next tick, so an auth-paused indexer on an idle chat never resumes. The next send hands a new job to the indexer.

Why this blocks the plan:
- An implementer who follows the plan hits a red CI guard. They would have to change a guard's timing or intent, or production behaviour, with no plan row. Gate 2 could not check that change against the plan (MC-329 hand-back rule).
- The behaviour change (N = `PAUSE_AUTH_MS`, so the resume-after-auth-pause path is dead for idle chats) is a consequence of MC-9860 that the plan should state correctly.

Required:
1. Add a changed-guard row (C5) for `hybridIndexer.test.ts` "G-idx-err" and list the file under Expected files. Keep the guard's intent (the 600 s and 60 s pause lengths). One way: keep the chat in use across the auth pause, for example with a second send well inside the window (around t0 + 300 000), so the due time passes the pause end. Avoid a second send near t0 + 12 000: the release and the pause tick would then fall on the same fake instant and depend on timer order. Alternatively, split the test into a pause-length guard and a new guard of the post-T8 behaviour (an idle release drops the paused job, and the next send resumes indexing). Either way, the row says which assertion changes and why, and is labelled a compatibility guard with a timing change only.
2. Correct the Risks line to the real effect: an auth-paused or long-paused indexer on a chat idle for N loses its job with the store, and indexing resumes on the next send. No vectors are lost from disk, because a clean store has nothing unwritten, and a store with unpersisted rows is persisted before release.
3. Recheck the other C1 suites for cumulative fake-time advances of at least N while a used store is mapped. My grep found none besides this test (see Evidence), but the designer owns the claim.

### E1 EDITORIAL (fix-in-this-PR wording; Stage 2 `beginUse`/`endUse`)

- `discardChroMemoryIndex` deletes the key's record "before the existing body" whether or not a send holds the key. `endUse(key)` is specified only as `holds--`; if 0, set `lastUse` and arm. If a discard lands during a held send, `endUse` finds no record (or a newer one).
- Literal readings go wrong in three ways:
  - `residency.get(key)!.holds--` throws inside `runChroMemoryCore`'s `finally`. That breaks the core's "never rejects" contract (`shadow.ts:365-372`), and `runChroMemoryShadow` (`:397-401`) does not catch it.
  - Get-or-create leaves `holds = -1` on a fresh record.
  - Decrementing a newer record can zero it while another send holds the key.
- Discard callers are UI actions (`index-tab.svelte:50`, `commandShortcuts.ts:238`), so the window is reachable, though rare.
- The outcome is bounded: at worst a store created after the discard by the same send gets no timer until its next send or a cap eviction. There is no F-1 data path, because the discard already deleted the folder and the record. That is why this is not blocking.
- State that `beginUse` returns its record and `endUse` takes that record. If the record is no longer `residency.get(key)`, `endUse` only arms the current record, if any. It never throws.

### E2 EDITORIAL (wording)

- A10j (ii) says "a's head lists unit 0". A head lists chunk numbers. Say "a's folder holds unit 0's row" (for example, `loadPersisted` returns it).
- A10i uses `tS1` without defining it. State "take `tS1 = Date.now()` after s1's send", as A10t does for `tS`.

## Round 2 dispositions (v3 gives no rebuttals; each "ADDRESSED" claim checked against v3 and the source)

- S1 (lost v1 content): ACCEPTED, closed. v3 contains:
  - the `PersistOutcome` type, with three kinds and `failed` as a `not-persisted` reason;
  - the 15-branch table;
  - both adapters;
  - full test paths;
  - the helper definitions (`residentWithUnpersisted`, `deferredStore` with `open`/`held` and predicates, `firstSession`, `send`, `sendWaiting`, `idle`, `settle`, `to`, `docCount`, `readHead`, `keyOf`, `gatedStore`, the dispose spy, `unit`);
  - O1-O10 and C4;
  - E1 and E2 with expected text (`expected 29 to be 30`, `expected 1 to be 0`, `expected 2 to be 3`);
  - A10g, R1-R8, Risks, the device row and the premises.
  Nothing in v3 points at an earlier version.
- E1 (`failed` versus "accept otherwise"): ACCEPTED, closed. The accept rule is stated positively (PLAN.md:99-100). M30 is killed by A10f (iii).
- E2 (eviction under a permanent conflict): ACCEPTED, closed (Risks, PLAN.md:292).
- E3 (lexical sends hold the key): ACCEPTED, closed (Risks, PLAN.md:294).
- E4 (M25 wording and wall-clock limit): ACCEPTED, closed (PLAN.md:281).
- E5 (C3 order and reset list): ACCEPTED, closed. C3 now waits a macrotask, flushes, then waits another macrotask. The reset list is exact. `shadow.test.ts` and `inject.test.ts` reset in `beforeEach` (`:59`, `:130`) and use no embedder.
- E6 (persisted GC exposure): ACCEPTED, closed (Risks, PLAN.md:295).
- Round 1 S1-S3, E1 and E2: the round 2 acceptances still hold. v3 left the mechanism unchanged.

## Scenario checks against source (REASONING; no implementation exists)

- F-1a (send during release):
  - The key stays mapped until accept. A same-slot send reuses `s.dense` (`shadow.ts:428`). A new-slot send reuses the store through `denseStoreFor` (`:183-185`). A prefetch returns on `has` (`:222`).
  - `beginUse` bumps the epoch, so the continuation cancels. `arm` returns while `releasing`, and the cancel calls `arm` after clearing it.
  - CLOSED. A10b and A10b-switch reach both paths.
- F-1b (send after release):
  - Accept requires `written`. The snapshot is taken when the op runs (`vectorPersist.ts:539`), and any later `set` cancels through `writeCount`.
  - `slot.dense` is cleared, so the next send builds a store whose `loadVectors` reads the new head.
  - `loadPersisted` lets the later chunk win for a duplicated unit (`vectorPersist.ts:299`, `byUnit.set`), so A10c's `vectors === 30` after an incremental g=2 holds.
  - CLOSED.
- F-1c (order):
  - `persistWithOutcome` enqueues on the shared `chain`. `written` maps only to `:594`, after the head write at `:579`.
  - Deferred ops return false and stay remembered (`:445-457`).
  - The clean path is equivalent to `:540`, because marks are set only after the head write (`:580`) and a folder delete resets live marks (`:526-528`).
  - CLOSED. O10 and M32 cover the chain order.
- F-1d (app kill): chunks are written before the head (`:569-579`). A10g is a diagnostic that passes before and after, as labelled. STATED LIMITATION.
- F-1e (generation check at `:555`):
  - With stage 3, no second store for a key exists while an older op is queued, except after accept or discard.
  - After accept, leftover ops of the disposed store are no-ops (`:533`).
  - After a discard, the delete op is serialized behind the in-flight op, and `resetLiveMarks` resets the new store, which A10i traces.
  - The only remaining caller that passes `given`, `releaseChroMemoryPrefetch` (`shadow.ts:239`), serves stores with no seq-0 rows.
  - CLOSED, including the eviction fold. If stage 3 is dropped, the old loop disposes the store, and an idle attempt in flight cancels on `store.disposed` or the map check.
- Bounded retries:
  - Continuations only call `arm`, which only calls `setTimeout`.
  - `not-persisted` pushes `retryAt` out by N (idle) or 30 s (evicting).
  - `not-loaded` and `gated` return before any store I/O (`:534-537`).
  - A10j (i) and (ii) kill the immediate-restart mutant (M25), with the stated external wall-clock limit.

## N-1 mapping (`vectorPersist.ts:530-595`, all 15 rows checked)

- Unpersistable `:532`. Disposed `:533`.
- Not-loaded `:534`: deferred.
- Gate skip `:536`, from `:435`, `:436` or `:441`.
- Gated `:537`: deferred.
- Clean `:540` and `:564`.
- Unwritable `:542` and `:575`.
- Foreign `:553`, generation `:555` and head-moved `:576`: `not-persisted`.
- Written `:594`. Cleanup errors at `:584-593` are swallowed.
- A throw (`:547`, `:551`, `:570`, `:571`, `:576`, `:578`, `:579`) becomes `failed` through the adapter.

The `requestPersist` adapter (`!isDeferred`) reproduces today's boolean exactly: false only for rows 4 and 6. C4 kills M24. `memoryByteStore.write` records a key only after `failWrite` passes, so O4's "`mem.writes` empty" is sound.

## Mutant-to-test map (REASONING)

I traced every mutant except M18b, M24 and M32, which round 2 or the O rows cover directly:
- M12: A10 (i)
- M13: A10b (disposed store gives `building`)
- M14: A10 (ii)
- M15: A10 (iii)
- M17a: A10b "not disposed"
- M17b: A10b-switch `vectors === 30`
- M18a: A10f (i)
- M19: A10c head g=2
- M20: A10b/A10d "key present"
- M21: A10c `vectors === 30`
- M22: A10h (i) "resident"
- M23: A10h (ii) and A10t
- M25: A10j
- M26: A10t
- M27: A10c and A10f (i)
- M28: A10k
- M29: A10l (`[c, K]` and K not disposed)
- M30: A10f (iii)

No mutant lacks a killing test.

## Real-store fixtures (MC-329)

Every A10, E and O row uses the real `DenseStore`, the real indexer (`scheduleDenseIndexing`), the real `requestPersist`/`runPersist` writer, the real `loadVectors` and `createMemoryByteStore`, or a delegating wrapper over it.

The hand-built bytes are:
- O5's `encodeHead` g=9: the real encoder, as in G21 at `vectorPersist.test.ts:486-487`;
- O8's newer-version head: the existing convention, as in G7 at `:368-370`.

Satisfied.

## Simpler path (advisory, MC-777)

None found. The remaining defect comes from N (MC-9860) equalling `PAUSE_AUTH_MS` and from a missed existing test, not from the subsystem's structure. A per-key due time, with `enforceCap` only marking, is already the simple form.

## Evidence

- Everything above is REASONING from source reads. No tests were run: there is no implementation, and the plan's tests are DESIGNED, NOT DEMONSTRATED. S1 is a reasoned trace, not an executed failure.
- Commands:
  - `git -C <worktree> status --short` and `log -1 --oneline`: 2afae710e; untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`.
  - `Get-FileHash` on both PLAN.md copies: equal.
- Files read at 2afae710e:
  - `shadow.ts:140-259`, `:360-509` and `:560-797`;
  - `vectorPersist.ts:340-718` and `loadPersisted` `:270-307`;
  - `dense.ts:8-243`;
  - `denseIndexer.ts:30-221`;
  - `tests/memoryByteStore.ts` (whole);
  - `tests/denseFixtures.ts:45-202`;
  - `tests/vectorPersistLifecycle.test.ts:1-150` and `:270-310`;
  - `tests/hybrid.test.ts:385-414`;
  - `tests/hybridIndexer.test.ts:1-95` and `:255-364`;
  - `tests/vectorPersist.test.ts:362-372` and `:478-513`;
  - `sendChatHookStall.svelte.test.ts:1215-1282`, which has no ChroMemory reference (grep: 0 matches);
  - `Agents/stages/1619/PLAN.md` lines 121, 145-155 and 168; `STAGE_HANDOFF.md:50-56`.
- Greps:
  - Fake-time advances in `chroMemory/tests`: all files listed. The only cumulative advance of at least N with a used store mapped is `hybridIndexer.test.ts:271`. The `loreVectorFill` loops do not use the shadow entry points.
  - Callers of the shadow entry points in tests: 11 files. The slash and modal suites mock it or call only `discardChroMemoryIndex`.
  - `runAllTimers|getTimerCount` in `src/ts/process`: none touches a hybrid store.
  - `resetChroMemoryShadowForTests|embedder|hybrid` in `inject.test.ts` and `shadow.test.ts`: both reset in `beforeEach`; neither has an embedder.
  - Vector constants: `MAX_DIM` 8192, `MAX_CHUNK_JSON_BYTES` 1 048 576 (O9 rows feasible), `PERSIST_EVERY_BATCHES` 32 (so `residentWithUnpersisted` step 3 fails only on the exit persist, as stated).
- Enumeration completeness: the C1 timing recheck is COMPLETE for `src/ts/process/memory/chroMemory/tests` and the two `sendChat*` suites C1 names. It is PARTIAL for other suites that reach the shadow only through mocks.

## Artifacts

This file only (`C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/gate1-r3.md`). No repository writes and no scratch code.
