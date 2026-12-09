RECOMMENDATION: keep the v3 mechanism (the release wins and ends that chat's indexer job); v4 is v3 plus a small marked delta (changed guard C5, new guard A10m, a widened Risks line, a per-test sweep table, r3 E1/E2), reviewed as a delta. No maintainer question is needed.

# #1632 advisor 1: escalation after three substantive Gate 1 rejects

Trigger: valid (r1, r2, r3 all substantive). Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8` at 2afae710e, read only. Paths below are relative to it; `chroMemory/` = `src/ts/process/memory/chroMemory/`. Everything here is REASONING from source reads and greps. Nothing was executed, and no implementation exists.

## Summary

- Q1: the r3 fix is the right kind, but its Risks sentence is still too narrow. Do not make a live indexer job hold the store.
- Q2: a design matter the plan may settle. It follows from MC-9723 and MC-9861. Holding the store for a pending job is the option that would need a ruling.
- Q3: the plan proves the new mechanism row by row but covers existing dependents of store residency with blanket claims. Each fresh full read of 46 KB then finds the next one. v4 must enumerate them and be reviewed as a delta.
- r3's S1 trace is CONFIRMED by my own read (see Evidence).

## ROOT CAUSE

- Of S1: the indexer's job is live only while `slot === s && s.dense === store && !store.disposed` (`chroMemory/shadow.ts:738`). The release clears `slot.dense` and disposes, so the job is dropped at its next tick (`chroMemory/denseIndexer.ts:94-96`) or loop pass (`:164-166`). v3 noticed N = `PAUSE_AUTH_MS` in Risks (PLAN-v3.md:298) but did not trace it through `isLive`.
- Of the three rejects: v3 lists 33 new test rows and 21 mutants, but existing behaviour rests on one row, C1 ("passes before and after", PLAN-v3.md:257), with no per-test evidence. r2's E6 (`liveSegs`) and r3's S1 (`isLive`) are the same class: readers of "a used store stays mapped". v2 was also a delta against a file that was overwritten, which cost round 2.

## MISSED INSIGHT

The auth pause is one case of a wider rule: a release ends any unfinished indexing of that chat. The cases, all from `denseIndexer.ts`:

1. Auth pause of 600 s (`chroMemory/dense.ts:19,371`): the job would resume at t0 + 612 s, after the release at t0 + 600 s.
2. Repeated 60 s error pauses (`dense.ts:21`): a provider that stays down for N idle minutes. `lastWriteAt` never moves, so the release fires.
3. A job waiting for an event (`plan()` returns null, `denseIndexer.ts:82-89`): the page went hidden before the 12 s quiet ended. The clean store is released on the hidden page (A10k), and the job drops when the page is visible again. On a phone this is the common case: send, read, switch apps.
4. One batch in flight at the fire (a retry that started just before N): its result is discarded (`denseIndexer.ts:194`), at most `DENSE_BATCH` = 16 units (`dense.ts:15`).

In every case the next send of that chat builds a store, loads the folder and hands the indexer a new job (`shadow.ts:428,723-739`). No stored vector is lost: the clean path needs `!hasUnpersisted()`, and a store with unwritten rows is persisted first or stays resident. The cost is that the first send after the release ranks without the units not yet embedded, and case 4 pays one batch twice.

Case 3 decides Q1. If a live job held the store, every send followed by backgrounding inside the quiet window would pin about 85 MiB for the whole background period. A wrong API key would pin it for the page's life. That defeats T8 where it matters and contradicts MC-9723 ("not kept resident").

## RECOMMENDED STRATEGY (direction for the v4 designer)

Q1 answer: option A, the release wins. Weighing:
- Memory: A releases always. A hold loses the payoff in cases 1 to 3.
- Simplicity: A changes nothing in the mechanism. A hold needs a new export or drop callback in `denseIndexer.ts` (out of scope in v3), a re-arm rule, tests and mutants.
- Data loss: none under A (above).
- Test churn: one retimed guard and one new guard.
- Side benefit: a failing provider is no longer retried forever on an idle chat.

Q2 answer: no AskUserQuestion. MC-9723 accepts that "a later return pays the first-send cost again". MC-9861 already accepts re-embedding as the price of a release, which is a harsher cost than A's. `docs/workflow/gates.md:166` reserves the maintainer for missing trade-offs. Disclose the consequence in Risks and in the PR body. If the session still prefers to ask, the wording is: "When a chat's vectors are released after 10 idle minutes and its indexing was not finished (provider error, or the app in the background): (1) stop, and resume on the next message in that chat (Recommended: always frees the memory, nothing saved is lost); (2) keep the vectors in memory until indexing finishes (stays in memory for as long as the provider fails or the app is in the background)."

v4 edits. Keep v3 byte-identical elsewhere, and open with a list of the changed sections.

1. C5, changed guard, `chroMemory/tests/hybridIndexer.test.ts:266-274` (auth half only; the network half at `:276-285` totals 72 s and is unchanged).
   - Replace the single `PAUSE_AUTH_MS - 1` advance with: advance `PAUSE_AUTH_MS / 2`, send again with the same embedder, expect 1 call, advance `PAUSE_AUTH_MS / 2 - 1`, expect 1, advance 1, expect 2.
   - Why it holds: the second send lands at t0 + 312 s inside the pause. `fuseWithDense` returns on the pause before any query (`shadow.ts:438-442`). The new job's tick plans the pause end (`denseIndexer.ts:84-85`). The release moves to t0 + 912 s, and the pause tick stays at t0 + 612 s. No two timers share an instant.
   - Class: compatibility guard, timing change only. It must also pass on main. The implementer demonstrates that in the same scratch run as E1/E2.
   - Add the file to Expected files and take it out of C1.
2. A10m, new guard in `vectorRelease.test.ts`.
   - `firstSession()`. Send `EDITED7` with an embedder that has `conceptEmbedder`'s model key and whose `embedDocuments` records the call and rejects with the auth body (shape of `hybridIndexer.test.ts:56-67`). Take `tS`, then `idle()`: 1 call, store clean.
   - `to(tS + N + 1)`, `settle()`: disposed, key absent, `mem.writes` unchanged.
   - Advance `PAUSE_AUTH_MS`: still 1 call.
   - Send `EDITED7` with a fresh `conceptEmbedder`: `vectors === 29`. `idle()`: `docCount === 1`, head g=2.
   - New mutant M33: the clean-path accept neither disposes nor clears `slot.dense`. It must fail A10m at "still 1 call", and A10k.
3. Risks: replace PLAN-v3.md:298 with the four cases above and the no-loss statement. Add one line: a release while the chat stays open is not followed by a prefetch (`src/lib/ChatScreens/DefaultChatScreen.svelte:152-153` runs on open), so the next send waits up to `DENSE_LOAD_WAIT_MS` and goes out on the keyword order if the read is slower (`shadow.ts:431-432`). That is MC-9723's first-send cost.
4. Replace C1's blanket claim with the sweep table from Evidence below: each file, its longest fake-time span with a used store mapped, and the result. Add its rule: with no dense store, `endUse` deletes the record and arms no timer, so suites without hybrid retrieval are untouched.
5. Add a "Residency dependents" table with one row per reader and the effect after a release:
   - `shadow.ts:222`, `:428-436`, `:738`;
   - `denseIndexer.ts:94`, `:164`, `:194`, `:206`;
   - `chroMemory/vectorPersist.ts:513-523`, `:527`, `:533`, `:635`;
   - `chroMemory/dense.ts:148`, `:195`.
6. r3 E1: `beginUse` returns its record and `endUse` takes it. `endUse` never throws, and arms only the current record. r3 E2: both wording fixes.

For the orchestrator: seed round 4 with r3's verdict, the v3 to v4 diff and r3's accepted checks, and scope it to the delta plus r3's Required 1 to 3. A full re-derivation of an accepted 46 KB plan is what keeps producing new findings.

## NEXT INVESTIGATION

- Implementer, before any code, on a scratch copy of 2afae710e: run the retimed G-idx-err with E1 and E2.
  - G-idx-err passes: C5 stands as a compatibility guard.
  - G-idx-err fails on main: return to the designer with the output. Do not adjust the timing by hand.
- E1/E2: red with the named messages keeps stage 3. Otherwise v3's drop rule applies unchanged.

## DO NOT

- Do not make a live or paused indexer job a hold, and do not add a "running batch" hold. It pins the store in cases 1 to 3, and saving one 16-unit batch is not worth a second coupling.
- Do not change N or `PAUSE_AUTH_MS` to make the guard pass. N is MC-9860, and cases 2 and 3 remain at any N.
- Do not rewrite or shrink v3. Its mechanism was accepted twice, and a rewrite reopens all of it.
- Do not retime the guard with a second send near t0 + 12 s. The release and the pause tick would share a fake instant (r3).
- Do not split stage 3 out now. It is accepted and already conditional.

## UNCERTAINTY

- C5 and A10m are DESIGNED, NOT DEMONSTRATED. C5's pass on main is reasoned from `denseIndexer.ts:82-107,221-229`.
- Whether a backgrounded WebView runs the N timer is unmeasured. Either way the job is dropped once the page is visible and the timer has fired.
- The 85 MiB and 0.8 to 1.0 s figures are the plan's (n=1). I did not check them.

## Evidence

- S1 trace, CONFIRMED by reasoning: the send ends at t0 with no timer advance (`hybridIndexer.test.ts:268`), so `lastUse` = t0. The first embed rejects at t0 + 12 s, and the pause ends at t0 + 612 s (`dense.ts:369-372`). The clean store is released at t0 + 600 s, inside the advance at `:271`. The tick at t0 + 612 s drops the job, so `:274` sees 1 call.
- Sweep of fake-time spans. Query: test files under `src` naming hybrid retrieval or a dense embedder dependency (19 files), of which 7 advance fake time. Listed 7 of 7, COMPLETE for that query.

| File | Longest span with a used store mapped | Result under T8 |
|---|---|---|
| `hybridIndexer.test.ts` | 612 s at `:269-273`; next longest 198 s at `:343-350` | `:266` auth half fails (C5); all others unaffected |
| `hybrid.test.ts` | about 66 s (`:164-182`), 60 s (`:284`) | unaffected, apart from C3 |
| `vectorPersistLifecycle.test.ts` | 60 s (`:384`) | unaffected, apart from C2 |
| `vectorPrefetch.test.ts` | about 1.6 s (`LOAD_MS`, `:8`) | unaffected |
| `loreVectorFill.test.ts`, `loreRemoteGate.test.ts`, `loreRecall.test.ts` | spans over N exist (for example `loreVectorFill.test.ts:394`) | unaffected: 0 references to the shadow entry points, so no residency record |

- Real-timer suites that build a store: `keywordQuery.test.ts` and `sendChatContextTrim.svelte.test.ts:1843`. They leave only a pending timer, which is v3's existing Risks item.
- The other send suites with fake timers have 0 hybrid references: `sendChatLoreRecall`, `sendChatHookStall`, `sendChatNativeReplyPush`, `sendChatScriptStallReal`, `emotionDecisionSend`, `previewRunner`.
- PARTIAL: 26 UI suites that matched only a broad import filter were not opened. The no-store rule in edit 4 covers them.
- Residency dependents: a grep of `.disposed`, `denseStores`, `.dense`, `isLive` and `liveSegs` over non-test `src` gave the 13 chroMemory locations in edit 5. `tests/denseFixtures.ts:88` also reads `isLive`.
- Files read: `chroMemory/denseIndexer.ts` (whole); `chroMemory/shadow.ts:150-259,360-509,660-797`; `chroMemory/tests/hybridIndexer.test.ts` (whole); `chroMemory/dense.ts` constants and `:363-377`; PLAN-v3.md and gate1-r3.md (whole); `Agents/mc/1619.md` (MC-9723); `Agents/mc/1619-t8.md`; `Agents/stages/1619/PLAN.md:121-125,145-155,168`.
