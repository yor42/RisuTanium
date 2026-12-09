[REJECT]

# Gate 1 round 4: #1632 (T8 of #1619) ChroMemory used-store release after idle (v4 delta)

Reviewer: opus-reviewer, fresh and independent. I am not the designer, the advisor, or any earlier round's reviewer.

Snapshot:
- Worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8` at 2afae710e.
- `git status --short` shows only untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`, before and after my runs.
- The plan is `Agents/stages/1632/PLAN.md` v4. It is byte-identical to `%TEMP%/risu-b715/1632/PLAN.md` (checked with `cmp`).

Changed critical contract: the persisted-vector write lifecycle. That is the order of the release persist against dispose, key removal from `denseStores`, and the next read or write of the same chat.

## Summary

- **The delta is as listed.** `diff PLAN-v3.md PLAN.md` shows changes only in the 12 sections the delta table names. Nothing else in v3 changed.
- **Round 3 is closed except for its new guard.**
  - C5 closes r3 S1's red-guard problem. I ran C5 on main and it passes.
  - The widened Risks entry states the real effect.
  - The per-test sweep is complete.
  - r3 E1 and E2 are closed.
  - The designer's A10m deviation (a chat token held across the send) is sound. I checked its timing premise by running it.
- **One root cause breaks A10m and a fixture v3 relied on. I found it by execution, not by reasoning.**
  - A send in the same slot with edited texts but the same `raws` does not change the indexed unit text. `ChatUnitIndex.reconcile` reuses the held units for record keys it already has.
  - So A10m's failing embedder is never called, and A10m cannot pass on the fix (S1).
  - The v3 helper `residentWithUnpersisted` fails on main at its own step 5 (S2). Fourteen rows depend on it, including the reproducers E1 and E2.
  - The plan's own demonstration rule would then count E1/E2 as setup failures and drop stage 3 because of a fixture defect.
- **Fix.** One fixture rule repairs both: rebuild the index while keeping the store, for example by switching to another chat first. The mechanism needs no change.
- **Escalation note.** This is the fourth consecutive SUBSTANTIVE `[REJECT]`. The advisor was consulted before v4. The orchestrator decides whether a fifth revision needs advisor sign-off. The defect is a test-fixture fact, not the mechanism.

## Findings

### S1 SUBSTANTIVE: A10m's failing embedder is never called (delta). Follow-up class: fix-in-this-PR, because a designed guard that cannot pass is a failed acceptance row. Plan-level: yes (Required tests A10m, Mutants M33).

What A10m does:
1. `firstSession()`.
2. Holds a chat token.
3. Sends `EDITED7` with `raws: chat.texts` and the failing embedder `bad`, in the same slot.
4. Expects `bad.calls.length === 1` after `idle()`.

Why it fails:
- The slot's index is reused (`shadow.ts:489-497`, the same chat key).
- `reconcile` keys records by `chatId + rawHash` (`chatIndex.ts:37-41`). For keys it already holds, it keeps the held units (`chatIndex.ts:101-108`), so unit 7 keeps its old text.
- The store's entry for unit 7 matches the old text, so `missingNewestFirst` finds nothing.
- The indexer drops the job with no embed call (`denseIndexer.ts:174-177`). No pause starts and no release-ends-a-paused-job path is exercised.

Executed on main:
- `r4scratch/dbg.test.ts`, "same slot" case: `edited units 0`, the reconcile reports `added 0, rebuilt false`, and the edited send embeds 0 documents.
- `r4scratch/a10m.test.ts` (both orderings, same slot): `bad.calls` stays `[]`, so `expected [] to have a length of 1 but got +0`.
- The fix does not change `reconcile` or the indexer's `missingNewestFirst`, so the result is the same on the fix. That last step is REASONING.

Consequences:
- A10m fails at its first `bad.calls` check under the designed mechanism.
- M33 then has only A10k as a killer. A10k kills it only through the `disposed` check, not through the "release ends the job" behaviour A10m was meant to pin.

Required: make the edited text reach the index while the store stays the same.
- One way: before the `bad` send, send another chat, for example `send(null, { chatId: 'other' })` (no embedder, so no store and no record). The CHAT send then builds a fresh index with `EDITED7`, and `denseStoreFor` reuses s0 from `denseStores`.
- I ran this variant on main (`r4scratch/a10m-switch.test.ts`). With the designer's token order the embed lands at exactly tS + 12 000 and the pause ends at tS + 612 000. Both PASS.
- Another way: use a fresh chat with no first session. The store is empty and clean, the first batch is rejected, and the clean release follows.
- Either way, add a step asserting that the job's store is s0 (or that `lastJob.units()` carries "(edited)"), so the premise cannot silently fail again.

### S2 SUBSTANTIVE: the same defect in the v3 fixture `residentWithUnpersisted` and the same-slot `EDITED79` sends. Reopened because executed evidence invalidates the round 2 and round 3 acceptance, which was by reasoning. Follow-up class: fix-in-this-PR. Plan-level: yes (Fixture helpers; A10e, A10e-switch, E2; demonstration rule).

What the helper does: `firstSession()`, then step 3 sends `EDITED7` with `raws: chat.texts` in the same slot under `failWrite`. Step 5 asserts `docCount(e1) === 1` and `hasUnpersisted()`.

Executed on main: `r4scratch/fixture.test.ts` copies the setup of `vectorPersistLifecycle.test.ts:1-55` (store2, `createMemoryByteStore`, the hoisted `h` mocks). It printed `edited-units=0 docCount(e1)=0 unpersisted=false sameStore=true` and failed with `expected +0 to be 1`.

Consequences (REASONING from the executed fact):
- **Rows that fail at setup on main and on the fix:** A10b, A10b-switch, A10c, A10d, A10e, A10e-switch, A10f (i)-(iii), A10g, A10h (i), A10i, A10j (i), A10l, E1 and E2.
- **E1/E2 and stage 3.** The demonstration rule says a setup failure "does not count", and "if neither fails, apply the stage 3 drop rule". As written, the pre-check would drop the eviction fold (R8) for a fixture reason.
- **The `EDITED79` sends.** These are in A10e (e1, e2), A10e-switch and E2. Each follows an `EDITED7` send in the same slot with the same `raws`, so unit 9's new text never reaches the index either. This is the same `reconcile` branch; I executed it for unit 7 only.
  - The "head g=3" assertions would fail on the fix.
  - E2 would show `expected 2 to be 3` on main for the wrong reason: nothing was embedded, not the generation skip at `vectorPersist.ts:555`. That message would look like a valid reproduction.
- **Rows I found unaffected:**
  - Rows whose edited CHAT send follows sends of other chats get a fresh index, for example E1's CHAT send after b and c.
  - So does A10c's CHAT send after a release, which leaves the slot but clears `slot.dense`. It is correct only once the helper's index already holds `EDITED7`.

Required:
1. State one fixture rule: an edit sent with unchanged `raws` reaches the index only through a fresh slot index (a chat switch or a fresh chat), never in the same slot.
2. Apply it to `residentWithUnpersisted` step 3 and to every same-slot `EDITED79` send.
3. Add the cheap premise assertions, such as "(edited)" present in `lastJob.units()` and `lastJob.store === s0`.
4. Extend the implementer's pre-check (Open items): run `residentWithUnpersisted` on main before E1/E2, and record that it passes. A failing helper is a fixture defect to return to the designer, not a non-reproduction.

### E1 EDITORIAL (Existing-test sweep, rule paragraph). Follow-up class: known-limitation (wording).

- The completeness note says UI suites outside Q1/Q2 have "no shadow import".
- That is not accurate: about 30 `DefaultChatScreen`/`ChatScreen` suites import `shadow.ts` transitively, and `DefaultChatScreen.svelte:144-154` calls `prefetchChroMemoryVectors` on open.
- The conclusion still holds. A prefetch needs hybrid retrieval (`shadow.ts:218`, default `lexical` at `settings.ts:42,45`), and a prefetch-only key arms no timer (Stage 2 `arm`).
- Say that instead.

### E2 EDITORIAL (Residency dependents, `denseIndexer.ts:206` row). Follow-up class: known-limitation (wording).

- "Covered by A10h (i)" overstates what A10h (i) tests. A10h (i) covers a `set` during a held release. It does not cover the exit persist of a disposed store.
- Say "by reasoning (the `writeCount` accept check, M22)".

## Delta items verified (verdict per item)

- **C5: CLOSED, executed.**
  - `r4scratch/c5.test.ts` "C5 as planned" uses the real hybridIndexer setup and the real shadow and indexer at 2afae710e. It PASSES on main.
  - The second send lands at t0 + 312 000 with `dense.state === 'paused'`. There is still 1 call at t0 + 611 999 and 2 calls at t0 + 612 000.
  - The unchanged network half passes, and nothing is unhandled.
  - Negative control: the same file with the first 2 changed to 3 FAILS (`to have a length of 3 but got 2`). So the assertions run.
  - On the fix (REASONING):
    - The second send's `beginUse` clears the t0 + 600 000 timer, and `endUse` re-arms it for t0 + 912 000 (lastWriteAt 0, retryAt 0).
    - The new job's tick is at t0 + 612 000 (`denseIndexer.ts:84-85,106,221-229`; `currentDensePause` clears at `until`, `dense.ts:364`).
    - No instant is shared.
  - The intent (600 s and 60 s) is unchanged.
- **r3 S1 trace: CONFIRMED by a diagnostic analogue.** In the second test of `c5.test.ts`, a `discardChroMemoryIndex` at t0 + 600 000 makes `isLive` false, and after `PAUSE_AUTH_MS` there is still 1 call.
  - This is a diagnostic, not the fix.
- **The designer's A10m deviation: ACCEPTED as sound, executed with a chat switch** (`r4scratch/a10m-switch.test.ts`).
  - Without a token, the edited send embeds at once, and the pause ends at tS + `PAUSE_AUTH_MS`. That is the same instant as the release at tS + N, as the designer says.
  - With the token held across the send and ended at tS, there are 0 calls at tS + 11 999 and 1 call at tS + 12 000. The pause ends at tS + 612 000.
  - The `hasUnpersisted() === false` assertion failed in that file. This is an artefact of my harness: the page mode is unset there, so the first session never persisted and its rows stayed seq 0. The lifecycle-fixture form would differ.
- **M33.** The logic is sound: under M33, `isLive` stays true and the run at tS + 612 000 calls `bad` again. But it is killed only once S1 is fixed; until then only A10k's `disposed` check kills it.
- **M34: sound (REASONING).**
  - In `vectorPersistLifecycle.test.ts:209-223`, the discard lands while the send waits in `settleWithin` (`shadow.ts:432`), and v4 deletes the record in the discard.
  - Under M34, `residency.get(key)!.holds--` throws in the core's `finally`. `runChroMemorySafely`'s catch (`shadow.ts:711-720`) publishes `blankTrace`, which has `dense: null` (`shadow.ts:291`).
  - So `trace.dense?.state` is undefined, not `'building'`. Killed.
- **Stage 2 `beginUse`/`endUse` (r3 E1): ACCEPTED, closed.** `endUse` never throws, leaves a stale record alone and arms only the current one. Both are synchronous, which matches the G-ticks constraint.
- **r3 E2 (A10i `tS1`, A10j (ii) wording): ACCEPTED, closed.**
- **Existing-test sweep: COMPLETE for its scope.**
  - Q1 reproduced: 18 test files import `shadow`/`denseIndexer`, which matches the plan.
  - Entry-point callers in tests: 8 suites in `chroMemory/tests`. The only production callers are `index.svelte.ts` and `DefaultChatScreen.svelte`.
  - The default retrieval is `lexical` (`settings.ts:42,45`). Among send suites, only `sendChatContextTrim` sets hybrid.
  - Every fake-time advance in `hybrid`, `vectorPrefetch`, `keywordQuery`, `vectorPersistLifecycle`, `shadow`, `inject`, `injectSubscriber` and `recallFloor` is below N. The largest is `5 * DENSE_IDLE_MS` = 60 000 (grep, 37 advance lines).
  - In `hybridIndexer`, only `:271` reaches N, which C5 handles.
  - See E1 for the UI-suite wording.
- **Residency dependents: checked against source.** I checked `shadow.ts:182-245,428-436,738,764-792`, `denseIndexer.ts:94,164,194,206`, `vectorPersist.ts:513-528,533,633-636` and `dense.ts:148,195`. The effects are as stated, apart from E2.
- **Risks, the four unfinished-indexing cases: CONFIRMED against `denseIndexer.ts` and `dense.ts:360-372`.**
  - Case 1 is executed by analogue (above).
  - The no-loss statement holds. `prune` and failed batches create no seq-0 rows (`dense.ts:188-191,212-235`), so the clean path drops nothing unwritten.
  - The prefetch line is correct: the effect tracks only chat identity and settings (`DefaultChatScreen.svelte:144-154`).
- **Contradictions with the unchanged v3 body or F-1 (a)-(e).** None introduced by the delta. S2 is a defect inside the v3 body that the delta inherits, not a contradiction.

## Round 3 dispositions (the plan gives no rebuttals)

- **S1: PARTLY CLOSED.**
  - Required 1 (C5 row and Expected files) is ACCEPTED.
  - Required 2 (Risks) is ACCEPTED.
  - Required 3 (sweep) is ACCEPTED.
  - The added guard A10m is defective (S1 above).
- **E1: ACCEPTED, closed.**
- **E2: ACCEPTED, closed.**

## Simpler path (advisory, MC-777)

The mechanism is not the cause. Four rounds have found defects that reasoning reviews could not see but a short run shows. My fixture runs took about 3 s each on main.

A bounded process change would remove this failure class: before Gate 1 of a revision, the designer or implementer runs every new fixture helper and every guard premise that can run on main from a scratch file, and the plan records the output. One example is the helper's step-5 assertions. The scratch setup used here could be reused as is; see Artifacts. None found for the mechanism itself.

## Evidence

All test runs are on main source 2afae710e. Vitest 4.1.12 ran from the worktree's `node_modules` junction with `--root <worktree> --dir <scratch> --config <scratch>/vitest.r4.config.mts`. That config spreads the worktree `vitest.config.ts` and adds `server.fs.strict: false`, an absolute `setupFiles` path and a scratch `include`. The first attempt, with the worktree config alone, failed with `Cannot find module '/@fs/...'`; that is a setup failure, not a result. No implementation of the plan exists, so nothing was run against the fix.

| Run | File | Result |
|---|---|---|
| C5 | `r4scratch/c5.test.ts` | 3 passed (C5 as planned; release-analogue diagnostic; second-send timing) |
| negative control | the same file with the first `toHaveLength(2)` changed to 3 (deleted afterwards) | that test FAILED, `got 2`; the other 5 passed |
| same-slot edit | `r4scratch/dbg.test.ts` | same slot: `edited units 0`, `added 0`, edited send 0 docs. After a reset: `edited units 1`, `rebuilt true` |
| A10m as written | `r4scratch/a10m.test.ts` | 2 failed: `expected [] to have a length of 1 but got +0` |
| A10m premise with a switch | `r4scratch/a10m-switch.test.ts` | without a token, embed at tS (PASS); with the token, embed at tS + 12 000 and pause to tS + 612 000 (timing PASS; the final `hasUnpersisted` is a harness artefact) |
| v3 helper | `r4scratch/fixture.test.ts` (lifecycle fixture copy) | FAILED: `edited-units=0 docCount(e1)=0 unpersisted=false sameStore=true`, `expected +0 to be 1` |

Logs: `c5-run.txt`, `both-run.txt`, `dbg-run.txt`, `a10m-run.txt`, `a10m-switch-run.txt`, `fixture-run.txt`.

Source read at 2afae710e:
- `denseIndexer.ts` (whole);
- `tests/hybridIndexer.test.ts` (whole);
- `shadow.ts:176-296,360-509,660-797`;
- `dense.ts` (constants, `:140-240`, `:360-377`);
- `vectorPersist.ts:420-544,615-638`;
- `chatIndex.ts:37-41,70-110`;
- `tests/denseFixtures.ts:40-130`;
- `tests/vectorPersistLifecycle.test.ts:1-234`;
- `settings.ts` (`retrieval` lines);
- `DefaultChatScreen.svelte:138-157`;
- `vitest.config.ts`.

Greps:
- Q1 pattern over `*.test.ts`: 18 files.
- Entry points `runChroMemorySafely|runChroMemoryShadow|prefetchChroMemoryVectors|scheduleDenseIndexing` over `src`: 12 files.
- `['"]hybrid['"]` over `src`: 73 files. Most are the unrelated home-mode "hybrid". Among process send suites, only `sendChatContextTrim`.
- `ltmSettings|ltmOf\(|ltmEngine` in tests: 38 files. None are send suites besides `sendChatContextTrim` and `sendChatLoreRecall`, and the latter has no hybrid.
- `prefetchChroMemoryVectors|DefaultChatScreen` in tests: 38 files, all UI or theme suites, plus `vectorPrefetch`.
- Fake-timer advances in the 8 store-building and engine suites: all below N.

Enumeration: the sweep recheck is COMPLETE for Q1, the entry-point callers and the hybrid-setting send suites. The UI suites are covered by the prefetch-only rule (E1) and were not opened individually (PARTIAL by file, COMPLETE by rule).

## Artifacts

Everything is outside the repository, under `C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/`:
- This report: `gate1-r4.md`.
- Scratch directory `r4scratch/`:
  - `vitest.r4.config.mts`;
  - `c5.test.ts`, `dbg.test.ts`, `a10m.test.ts`, `a10m-switch.test.ts`, `fixture.test.ts`;
  - the `*-run.txt` logs.
  - `neg.test.ts` was created and deleted.
- Incident (own process, no repository effect):
  - A shell fallback in one of my commands hung on a `python -` Store stub (PID 63820, mine). I stopped it.
  - After that, its `node -e` fallback rewrote `a10m-switch.test.ts` into an equivalent switch variant. I re-ran the file on disk, and the results above are from that file.
- No repository writes and no git or index operations. Worktree status is unchanged.
