[REJECT]

# Gate 1 round 2: #1632 (T8 of #1619) ChroMemory used-store release after idle

Reviewer: opus-reviewer (fresh and independent; not the designer, not the round 1 reviewer instance). Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8` at 2afae710e. `git status --short` shows only untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`. Plan reviewed: `Agents/stages/1632/PLAN.md` v2. It is byte-identical to `%TEMP%/risu-b715/1632/PLAN.md` (SHA-256 EEE6612A...AA234 for both).
Changed critical contract: the persisted-vector write lifecycle. That is the order of the release persist against dispose, removal of the key from `denseStores`, and the next read or write of the same chat.

## Summary

- The v2 mechanism closes round 1's S1, S2 and S3. Against the source it also closes F-1 (a), (b), (c) and (e) and states (d) as a limitation. The mechanism has three parts:
  - one due time per key;
  - attempts that start only from a timer fire;
  - `enforceCap` that only marks keys.
- I found no loop, no ordering defect and no release while a send holds the store.
- One SUBSTANTIVE defect blocks the plan, and it is a document defect, not a mechanism defect. v2 says it "keeps everything not named below by reference to v1 section names". But v1 was overwritten at the same path and exists nowhere else I could find. So the plan an implementer and Gate 2 will read has no definitions for:
  - the shared fixture helpers (`residentWithUnpersisted`, `deferredStore`, `open`);
  - O1-O8 and O10;
  - the E1 and E2 steps;
  - A10g;
  - the stage 1 outcome type.
- A related wording contradiction about the `failed` outcome sits in the release accept rule (E1 below).
- The mechanism needs no reconsideration at this second rejection. The next round can be a narrow completeness check.

## Findings

### S1 SUBSTANTIVE (fix-in-this-PR; plan-level: yes, the whole document: "Revision v2" preamble, Stage 1, Acceptance scenarios, Required tests, Device row, Risks)
- The plan says: "v1 is `Agents/stages/1632/PLAN.md`; this v2 replaces it and keeps everything not named below by reference to v1 section names" (PLAN.md:5). But v2 is that file.
- Observed:
  - The stage file and the temp file have the same hash.
  - A recursive name search of `%TEMP%/risu-b715` for `*1632*` finds only `1632/PLAN.md` (v2).
  - A grep of the worktree for the v1-only identifier `settleChroMemoryReleasesForTests` hits only v2, where it is named as dropped.
  - `Test-Path C:/Projects/RisuAI/Agents/stages/1632` is False.
  - The directory is untracked, so git holds no copy either.
- Load-bearing content now exists only in a lost file:
  - Shared fixture "as v1" (PLAN.md:96), including `residentWithUnpersisted()`, `deferredStore(pred)` and `open()`. They are not in the repository today: a grep of `src` finds none. A10b, A10b-switch, A10c, A10d, A10e, A10f, A10h, A10i, A10j and A10l are all defined on top of them. In particular, how `residentWithUnpersisted()` leaves unit 7 unpersisted after `idle()` decides whether A10c's "head g=2" and M19's kill are true. Round 1's S2 analysis depended on that same helper.
  - O1-O8 and O10 "as v1" (PLAN.md:110). These are the N-1 guards and M18's O3 kill.
  - E1 and E2 "as v1 with the same added step" (PLAN.md:121-122). These are the only regression reproducers. They decide whether stage 3, A10j, A10l, M25, M29, C2 and C3 exist at all (PLAN.md:134).
  - A10g "as v1" (PLAN.md:124), the I-8 (d) diagnostic.
  - Stage 1 "unchanged from v1" (PLAN.md:34): the `PersistOutcome` type, the 15-branch mapping and the adapter. v2's Invariants section lets a reader rebuild most of the mapping. It does not settle whether `failed` is a top-level kind (see E1).
  - R1-R6 (PLAN.md:30), the v1 risk list (PLAN.md:162), device row steps other than 1 and 4 (PLAN.md:187), and the P3 caller list (PLAN.md:174).
  - Expected files names `tests/vectorPersistOutcome.test.ts` and `tests/vectorRelease.test.ts`. The repository has no top-level `tests/`; the neighbouring suites live in `src/ts/process/memory/chroMemory/tests/`. Give full paths.
- Consequence: a fresh implementer would invent the fixture and the reproducers. Gate 2 could not check the hand-back's checklist against the plan (MC-329 hand-back rule). For a critical-contract change, that makes the plan not ready.
- Required: one self-contained plan document (v3). Restore the v1 sections that v2 references: fixture helper definitions, O1-O10, E1/E2 steps with their expected assertion text, A10g, the stage 1 type and branch mapping, R1-R6, risks, device row and premises. Merge them with the v2 changes. Keep the v2 mechanism as it is. If v1 cannot be recovered, the designer re-derives those sections.

### E1 EDITORIAL (fix with S1; known wording defect in a safety rule; Stage 2 `attempt`)
- PLAN.md:47-48 reads "If `outcome.kind === 'not-persisted'` ... retry; Accept otherwise". Stage 1 (PLAN.md:34) says throws are reported as `failed`.
- If `failed` is its own kind, a literal implementation accepts a failed write. It would delete the key and dispose a store whose vectors were never written. That contradicts I-8 ("A gated or failed persist leaves the store resident"), MC-9861 ("gated or failed persists still keep the store resident") and PLAN.md:23.
- A10f (iii) would catch it, so this is a wording defect, not a design one. State the accept rule positively: accept only `written` or `nothing-to-write`; every other kind retries. Also add a mutant "accept `failed`" that must fail A10f (iii).

### E2 EDITORIAL (known-limitation; Risks)
- Conflicts (`foreign` at `vectorPersist.ts:553`, generation at `:555`, and `head-moved` at `:576`, which turns into `:555` on the next attempt) never resolve inside a page. `persistedG` changes only on this store's own successful write (`:581`) or on `resetPersistMarks`.
- On the eviction path, v2 keeps such a store mapped and over `DENSE_CHAT_CAP` for the page's life. It does one folder list and one head read every `DENSE_EVICT_RETRY_MS` (30 s).
- MC-9861 rules conflicts resident for the idle store. It does not cover eviction. Main drops an evicted store whatever the conflict.
- Reaching this needs a second writer (two clients of the same Node server) or a newer-version head. Both are rare in this fork, so it is not blocking. Name it in Risks next to "over-cap memory while gated or failing". Optionally move the retry to N after the first conflict. The 30 s constant itself is bounded and timer-driven, so it is acceptable.

### E3 EDITORIAL (known-limitation; Stage 2 `beginUse`)
- `beginUse` and `endUse` wrap all of `runChroMemoryCore`, so lexical and shadow-mode sends (`dense` undefined, `shadow.ts:680-706`) also reset a mapped hybrid store's due time.
- If a chat switches to lexical retrieval and the user keeps sending, the old store stays resident until N after the last such send. That is no worse than main, but it is not "a send used the store".
- Either hold only when `input.dense?.embedder` is set, or name it in Risks.

### E4 EDITORIAL (Mutants, A10j)
- M25 joins two mutants. "A cancel calls `enforceCap`, which restarts" cannot restart anything under v2, because `enforceCap` only marks. Restate it as the v1 behaviour: the `not-persisted` continuation starts a new attempt without a timer. A10j kills both forms.
- PLAN.md:135 relies on "test timeout 10 s". A microtask-only spin blocks vitest's own timeout timer, so the kill shows as a hung worker. The mutant run needs an external wall-clock limit (for example the mutant script's process timeout). State that.

### E5 EDITORIAL (C3 timing; Risks claim)
- C3 waits "a real `setTimeout(0)` and `flushVectorPersist()`" and then asserts `storeA.disposed`. The accept runs in the attempt's continuation after `persistWithOutcome` resolves. Depending on how that promise is resolved relative to the chain link, `flushVectorPersist` can return before it.
- Use the same order as `settle()`: macrotask, then flush, then another macrotask. The rig at `hybrid.test.ts:398-408` uses real timers.
- Risks (PLAN.md:165) says every suite calls `resetChroMemoryShadowForTests` in `beforeEach`. `injectSubscriber.test.ts` calls `runChroMemorySafely` and never resets. It is harmless: it has no embedder, so no store and no timer. Make the claim exact.

### E6 EDITORIAL (known-limitation; Risks, persisted GC)
- `liveSegs()` drops disposed stores (`vectorPersist.ts:513-523`). After a release, the chat's folder is no longer protected from `evictOverCap` (`FOLDER_CAP = 8`, oldest `at` first, `vectorPersist.ts:356-366`).
- On main, the folder stays protected until two other chats push the store out. Under T8, it is unprotected N after idle even while the user stays in the chat. An eviction there costs a full re-embed on return.
- This is consistent (no memory state is left behind), but it changes the GC exposure of the persisted folder. Name it in Risks.

## Round 1 dispositions (v2 gives no rebuttals; each "ADDRESSED" claim checked against source)

- S1 (unbounded eviction restart): ACCEPTED, closed.
  - Continuations only call `arm`, which only calls `setTimeout`.
  - `enforceCap` only marks and never runs after a cancel.
  - After `not-persisted`, an evicting key waits 30 s and an idle key waits N.
  - A cancel re-arms with delay 0 only for an evicting key whose store got a `set`, and `set` comes from indexer batches that are a macrotask plus an embed apart (`denseIndexer.ts:180-199`).
  - The `not-loaded` and gated branches return before any I/O (`vectorPersist.ts:534-537`), so no microtask-only cycle remains.
  - A clean store, including a not-loaded prefetch, takes the synchronous clean path. That is safe: `importLoaded` is a no-op on a disposed store (`dense.ts:195`), and `loadVectors` skips its persist (`vectorPersist.ts:635`).
  - A10j (i) and (ii) kill the restart.
- S2 (about 2N): ACCEPTED, closed.
  - Due = max(lastUse, lastWriteAt) + N, and the fire re-arms only for the remainder.
  - A10t kills M23 (released before W+N-1) and M26 (still resident at W+N+1).
  - A10 (ii) and (iii) check out under the stated mutants. Under M14, `endUse` arms to W+N, which is about now+1000, so it releases before `to(now+N-1000)`. Under M15, the W+N fire releases during the held `countBlock` (`shadow.ts:579-587`).
- S3: ACCEPTED, closed.
  - A10b-switch and A10e-switch go through a new slot (`shadow.ts:488-493`), then `denseStoreFor` (`:428`, reuse at `:183-185`), so M17b is reached.
  - C4 kills M24: a remembered conflict op re-runs on hold release (`vectorPersist.ts:497`) or visibility (`:471-473`), and that adds lists and reads. Base never remembers a conflict, so C4 is a compatibility guard that passes before and after, as labelled.
  - M20's list no longer names A10e.
- E1 (record lifecycle): ACCEPTED.
  - The continuation binds to its record via `residency.get(key) === rec`.
  - `arm` clears the old timer.
  - A record is deleted when its key has no store.
  - `enforceCap` creates a record when none exists.
  - Discard and prefetch release delete the record.
- E2 (rulings): ACCEPTED. MC-9860 and MC-9861 are folded in, and the transparent cases are listed. MC-9861's text (`Agents/mc/1619-t8.md:11`) matches the invariants. Not reopened.

## Scenario checks against source (REASONING; no implementation exists)

- (a) Send during release:
  - The key stays in `denseStores` until accept. A same-slot send reuses `s.dense` (`shadow.ts:428`). A new-slot send reuses through `denseStoreFor` (`:183-185`). A prefetch returns on `has` (`:222`).
  - `beginUse` changes the epoch, and the continuation cancels.
  - The microtask gap between the core's `endUse` and `scheduleDense` (`shadow.ts:689-723`) cannot hold a fire, and an in-flight attempt is cancelled by the epoch. CLOSED.
- (b) Send after release:
  - Accept follows `written`. The snapshot is taken when the op runs (`vectorPersist.ts:539`). Any `set` after the attempt began cancels it through `writeCount`, so the disk holds every row the store held.
  - `slot.dense` is cleared, so `s.dense ??=` builds a fresh store whose real `loadVectors` reads the head directly (`:616-626`).
  - Exceptions accepted by MC-9861: oversize rows (`:376-380`) and second-dimension rows (`:543`). CLOSED.
- (c) Order: key removal, `slot.dense` clear and dispose happen in one synchronous block after `written` or `nothing-to-write`.
  - Gated and not-loaded results return `false` (`:534`, `:537`), stay remembered and report `not-persisted`.
  - The clean path matches `:540`, because marks are set only after the head write (`:579-580`), so no write in flight can coincide with it.
  - CLOSED, subject to E1's wording.
- (d) App kill mid-persist: chunks are written before the head (`:569-579`), so the previous head stays readable. A10g is a diagnostic. STATED LIMITATION (A10g's text is lost with v1, see S1).
- (e) Generation check (`:555`):
  - With stage 3, no snapshot eviction remains. A second store for a key exists only after accept or discard.
  - After accept, leftover remembered or queued ops of the old store have `given === null` and a disposed source, so they are no-ops (`:533`).
  - After discard, the delete op is serial after the in-flight release op, and `resetLiveMarks` (`:526-528`) resets the new store.
  - The only remaining `given` caller, `releaseChroMemoryPrefetch` (`shadow.ts:239`), serves stores with no seq-0 rows.
  - CLOSED, including the eviction path. If E1 and E2 are not red and stage 3 is dropped, the old loop stays as it is today, and an in-flight idle attempt cancels on `denseStores.get(key) !== store`.

## Other brief items

- N-1 mapping per `runPersist` branch:
  - `:532`/`:533` unpersistable, `:536` skip (including `getAppStore` rejecting, `:438-441`), `:540` and `:564` clean, `:542` dim, and `:575` no group: all `nothing-to-write`.
  - `:534` not-loaded and `:537` gated: deferred, `not-persisted`.
  - `:553`, `:555`, `:576`: conflict, `not-persisted`.
  - `:594`: written. A throw: failed.
  - This matches v2's Invariants section and MC-9861. The written type is lost with v1 (S1).
- Existing `requestPersist` callers are unchanged except `shadow.ts:199`, which stage 3 replaces. The adapter keeps `enqueue`'s remember rule (`:445-457`).
- No release while a send holds: the fire and the accept both check `holds`, and `beginUse` clears the timer.
- Release at N after last use: yes. The reply time is not counted, which v2 flags. That reading is within MC-9723, not reopened.
- `DENSE_EVICT_RETRY_MS` = 30 s: bounded and timer-driven. A gated attempt does no store I/O. Cost under a permanent conflict: see E2.
- Real-store fixtures (MC-329): yes for the defined rows (real indexer, `DenseStore`, writer, `loadVectors`, `createMemoryByteStore`). The helper definitions are lost (S1).
- Mutant-to-test map:
  - Each mutant names a killing test. I checked M14, M15, M17b, M20, M22, M23, M24, M25, M26, M28 and M29 by reasoning.
  - M22's kill rests on A10h (i)'s "resident" assertion, not on "reload embeds 0". Unit 11's vector is already on disk at g=1 with the same text.
  - No mutant covers "accept `failed`" (E1).
- Cited lines verified:
  - `shadow.ts` 182-205, 207-245, 373-394, 428-436, 450, 488-497, 579-587, 689-743, 764-792;
  - `vectorPersist.ts` 356-366, 420-499, 513-528, 530-595, 601-638;
  - `dense.ts` 11-29, 147-242;
  - `denseIndexer.ts` 37-44, 151-215;
  - `src/ts/chatDraftsModel.ts:186-188` (v2 cites it without `src/ts/`);
  - `hybrid.test.ts:56-69` and `:398-408` (rig with real timers, page mode unset by default, `pageStorageMode.ts:30`);
  - `vectorPersistLifecycle.test.ts:1-119` and `:284-297`;
  - `vectorPersist.test.ts:60-119` and `:480-493`;
  - `vectorPrefetch.test.ts:100-119`;
  - `memoryByteStore.ts` (records `lists`, `reads`, `writes`; `failWrite`).

## Simpler path (advisory, MC-777)

None found. v2 already uses the simplification from round 1: one due time per key, with `enforceCap` only marking. The remaining rejection comes from how the document was produced (an incremental v2 over a file it replaced), not from the subsystem's structure.

## Evidence

- Everything above is REASONING from source reads. No tests were run: there is no implementation, and the plan's tests are DESIGNED, NOT DEMONSTRATED.
- Commands:
  - `git -C <worktree> status --short` and `log -1 --oneline`: 2afae710e; untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`.
  - `Get-FileHash` on both PLAN.md copies: equal.
  - `Get-ChildItem -Recurse -Filter '*1632*'` over `%TEMP%/risu-b715`, in the background, filtered: only `1632/PLAN.md` matches plan-like names. The rest are unrelated build artefacts whose hashes contain "1632".
  - `Test-Path C:/Projects/RisuAI/Agents/stages/1632`: False.
  - Grep for `settleChroMemoryReleasesForTests` in the worktree: 1 file (v2).
  - Grep for `residentWithUnpersisted|deferredStore` in `src`: 0 matches.
  - Grep for `runChroMemorySafely|runChroMemoryShadow` in `src`: 10 files. Grep for `resetChroMemoryShadowForTests`: 10 files. `injectSubscriber.test.ts` has 0 embedder, hybrid or reset matches.
  - Grep for `MC-986[01]|MC-9723` under the worktree's `Agents`: read `Agents/mc/1619-t8.md` and `Agents/mc/1619.md:19-23`.
  - `Agents/stages/1619/PLAN.md` lines 101, 121-125, 149-150, 155 and 168: T8 row, I-8, A10e, A10f, the mutant list, R-10.
- A grep of all of `%TEMP%/risu-b715` for the v1 identifier timed out. The recursive name search covered the same tree. The search for v1 is therefore PARTIAL for content and COMPLETE for file names within `%TEMP%/risu-b715`, the worktree and the main checkout's `Agents/stages`.

## Artifacts

This file only (`C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/gate1-r2.md`). No repository writes and no scratch code. One background `Get-ChildItem` listing, whose output is in the harness task file, finished.
