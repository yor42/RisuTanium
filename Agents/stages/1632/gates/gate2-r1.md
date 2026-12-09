[REJECT]

# Gate 2 round 1: #1632 (T8 of #1619) ChroMemory used-store release after idle

Reviewer: opus-reviewer, fresh and independent. I did not design, implement or mutant-test this change.

## Summary

- One SUBSTANTIVE finding, and it is in the tests only. The shipped code does what the plan asks. But plan rule R7 has no guard for an idle key: after a `not-persisted` outcome, the next attempt must be at least N later and must come from a timer. My mutant G6 drops `retryAt` from the idle due time, and it survives every targeted file (149 of 149 pass). With G6 in place, one test copy that I extended counts **300 004 folder lists in N/2**, against 0 on the fix. On a phone that is a hot loop of store I/O and CPU. The fix is one assertion (S1).
- These execution claims hold:
  - E1 and E2 are red on main 2afae710e with the intended messages (`expected 29 to be 30` and `expected 2 to be 3`), after their premises pass.
  - On the fix, the 7 new and changed test files pass (105 tests), and the whole chroMemory folder passes (37 files, 557 tests). svelte-check reports 0 errors.
  - Mutants G7, G12 and G13 are killed.
  - M25's kill by crash is reproduced and pinned to the single A10j (i) test.
  - Git status and diff are byte-identical before and after my runs.
- The failure scenarios F-1a to F-1e hold, by source trace and the tests that kill the plan's mutants. F-1d is a diagnostic and a stated limitation.
- Two EDITORIAL findings:
  - The M34 "equivalent" claim is not accurate as worded (E1).
  - The hand-back has no MC-329 checklist table (E2). I checked R1 to R8 against the diff myself (table below).

## Findings

### S1: SUBSTANTIVE, fix-in-this-PR, plan-level: no (test addition inside Required tests row A10f (iii); the Mutants list may also add G6)

R7 and the brief item "retries timer-driven, with no microtask spin" have no guard for a non-evicting key. In `shadow.ts`, `dueOf` returns `Math.max(rec.lastUse + N, store.lastWriteAt + N, rec.retryAt)`. After a failed, gated, not-loaded or conflict outcome, only the `rec.retryAt` term stops `arm` from setting `setTimeout(0)` again and again.

- **Mutant G6** removes `, rec.retryAt` from that non-evicting return. It survived all 8 targeted files: 149 passed, exit 0.
- **Effect, executed.** I made a scratch copy of the test "guard: a failing persist keeps the store resident and the next attempt writes it" and added 4 lines after `expect(readHead()?.g).toBe(1)`: `const l1 = listsOf(CHAT); await vi.advanceTimersByTimeAsync(N / 2); await settle(); expect(listsOf(CHAT)).toBe(l1)`.
  - On the fix it passes.
  - Under G6 it fails at that line with `expected 300004 to be 4`. That is about one list, head read and failed chunk write per millisecond.
  - The hidden-page case runs the same loop, minus the I/O: an enqueue and remember on every macrotask. The hidden test asserts only that nothing was written.
- **Why existing tests miss it.** A10f (i) to (iii) check only residency and the final head. A10j checks list counts for the evicting (R) form only.
- **Required.** Add that assertion, or an equivalent count of lists or attempts, to the failing-persist test, and ideally to the hidden or hold test too (for example a `persistWithOutcome` spy or a `mem.lists` count). Show that it kills G6. Remediation is a test-only change, and a routine targeted review is enough.

### E1: EDITORIAL, known-limitation (wording in mutants-1.md and the PR body)

The report calls M34 (endUse decrements `residency.get(key)!` instead of the bound `rec`) equivalent given the catch. That holds only when the key has no record after the discard.

- **When it differs.** A discard happens while send A holds the key, then a second send B of the same chat starts (new record `rec2`), then A ends before B. Under M34, A decrements `rec2.holds`. That can arm a release while B still holds the key, which breaks the "no release while a send holds the key" rule.
- **The shipped code is correct here:** the `residency.get(key) === rec` identity check prevents it.
- **Why it is only a limitation.** The window needs two overlapping core runs of one chat. `runChroMemorySafely` has one production caller, sendChat at `src/ts/process/index.svelte.ts:2530`, so this is practically unreachable.
- **Required.** Reword the claim to "not killed; it differs only with overlapping same-chat sends after a discard". A new guard is optional.
- The M34b kill does show that the existing guard reaches the absent-record form.

### E2: EDITORIAL, known-limitation (process)

`impl-1.md` has no MC-329 table that answers each brief item as met, not met or amendment requested (gates.md, "Implementation briefs and hand-back"). The dispatch record `d-impl-1.json` carries no numbered checklist either. I built the check myself from PLAN.md R1 to R8 and the Required tests (below). Nothing is missing except the S1 guard.

## Requirements against the diff

| Req | Met? | Evidence |
|---|---|---|
| R1: exit keeps a used store; the prefetch-only exit is unchanged | met | `releaseChroMemoryPrefetch` returns unless `prefetchOnly.delete` succeeds; `fuseWithDense` deletes `prefetchOnly` at the send. Test at vectorRelease.test.ts:225; M12 killed |
| R2: release N after the later of last use and last write | met | `dueOf`; `fire` re-arms for the remainder. A10t at :280; M23 and M26 killed |
| R3: no release while held; a send during a release reuses the store and cancels | met | `beginUse` clears the timer and bumps `epoch`; `arm` and `fire` return while held; the accept checks `epoch` and `holds`. Tests at :250, :296 and :315; M15, M17a and M17b killed; my G12 (`epoch++` dropped alone) killed by 5 tests |
| R4: awaited persist; key removal, `slot.dense` clear and dispose in one synchronous block after written or nothing-to-write | met | `attempt` accept block. A10d at :357 (`atDispose` is the head key); C2 spy; M13, M19 and M20 killed |
| R5: every not-persisted outcome stays resident and retries; nothing-to-write releases | met (code); retry spacing unguarded for idle keys (S1) | M18a and M30 killed; my G13 (a throw reported as written) killed by 3 tests |
| R6: outcome type; `requestPersist` keeps its boolean and remember rule | met | `isDeferred` is false only for `not-loaded` and `gated`, which are main's two `return false` branches; a throw still propagates to `enqueue`'s catch. My G7 (never remember) killed by vectorPersist.test.ts:678 and :719; M24 killed by C4 |
| R7: attempts only from timers; retries at least N (idle) or R (evicting) apart | met in code; idle half unguarded (S1); evicting half guarded by A10j (i) and M25 | Source: a continuation calls only `arm`, which only calls `setTimeout` |
| R8: eviction through the same release (E1 or E2 red first) | met | E1 and E2 red on main (executed below); `enforceCap` only marks keys |
| No added await in `runChroMemoryCore` | met | `beginUse` and `endUse` are synchronous inside try/finally; the G-ticks guard in hybrid.test.ts passes |
| Discard, prefetch release and test reset clear records | met | `dropResidency` in `discardChroMemoryIndex` and `releaseChroMemoryPrefetch`; the reset clears every timer; A10i at :575 |
| Honest types and comments | met | No `any`. `unknown` appears only in the copied `vi.hoisted` db and store slots, the same convention as vectorPersistLifecycle.test.ts:5-6. Comments state invariants, with no history and no line numbers |

## Failure scenarios (source trace plus executed tests)

- **F-1a** (send during a release): `denseStoreFor` and `s.dense ??=` still find the live store, because the key leaves only in the accept block. `beginUse` bumps `epoch`, so the continuation cancels and calls `arm`. Covered by the same-slot and new-slot tests; M17a, M17b and M20 killed; G12 killed.
- **F-1b** (send after a release reloads from disk): the key is removed only after `written`, and `loadVectors` reads after that. A10c at :341 passes (`vectors === 30`, `docCount(e2) === 0`); M19, M21 and M27 killed.
- **F-1c** (no removal on a gated, remembered, failed, foreign or generation outcome): the accept is a positive test on `kind`, so every `not-persisted` reason stays resident. M18a and M30 killed, G13 killed, O5, O6 and O8 report the conflict kinds. One residual is by reasoning only: a mapped store that is already disposed would spin at `setTimeout(0)` through the cancel path. That needs a disposed store left in `denseStores`. The only code that disposes such a store removes the key or drops the record in the same block (accept, `discardChroMemoryIndex`, `releaseChroMemoryPrefetch`, the test reset). I found no other path, so it is unreachable.
- **F-1d** (kill mid-persist): A10g at :505 is labelled diagnostic and passes. The folder stays at g=1 and recovers. This is the stated limitation I-8 (d).
- **F-1e** (the generation check never skips a newer persist): E2 is red on main and green on the fix. The new-slot test at :424 covers the release path.

## Deviations and mutant judgements

| Item | Verdict |
|---|---|
| Deviation 1 (A10 (ii) anchors on `tUse`) | ACCEPTED. The plan's `to(Date.now()+N-1000)` measured from after the 14 s `idle()` would pass the due time. The test also asserts `lastWriteAt` is unchanged (:242), and M14 is killed |
| Deviation 2 (A10f split into three tests) | ACCEPTED. The helper writes disk state, so it cannot run twice in one test |
| Deviation 3 (rows merged into 21 themed tests) | ACCEPTED. The mutant attribution in mutants-1.md shows that each plan row's mutant is still killed |
| Deviation 4 (the scratch stand-ins replaced by the real release and getter) | ACCEPTED. This is the intended form |
| M34 "equivalent" | NOT ACCEPTED as worded (E1). Acceptable as a known limitation |
| M25 killed by a worker heap crash | ACCEPTED. A microtask spin starves the event loop, so neither vitest's `testTimeout` nor the fake-timer loop limit can fire, and a clean timeout is impossible without instrumenting the source. My isolated rerun, filtered by `-t "keeps failing is retried every R"`, gave `FATAL ERROR: ... JavaScript heap out of memory` and `Worker exited unexpectedly`. That pins the kill to A10j (i), and the plan allowed a hang as a kill |

Observation, not a finding: `beginUse` sits before the core's `try`. It cannot throw in practice (map operations and `setTimeout`), and `runChroMemorySafely` catches a rejection anyway.

## Evidence (executed)

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8`, HEAD 2afae710e. Uncommitted diff: 6 modified files and 3 untracked test files, plus the untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`. `origin/main` is now 597f4c670, with no chroMemory diff against 2afae710e. Runtime: node with the worktree's `node_modules/vitest/vitest.mjs` (v4.1.12), Windows 11.

1. **Fix, targeted.** Command: `node node_modules/vitest/vitest.mjs run` over vectorEvict, vectorRelease, vectorPersistOutcome, vectorPersistLifecycle, hybrid, hybridIndexer and vectorPrefetch. Result: 7 files, 105 tests passed, exit 0 (`g2scratch/fix-run.txt`).
2. **Fix, folder.** Command: the same runner on `src/ts/process/memory/chroMemory`. Result: 37 files, 557 tests passed, exit 0 (`folder-run.txt`).
3. **E1 and E2 on main by load-time substitution.** The scratch config `vitest.swap.config.mjs` serves the `git show 2afae710e:` copies of shadow.ts, vectorPersist.ts and dense.ts. `loaded.log` lists all three. Result: E1 fails at vectorEvict.test.ts:172 with `expected 29 to be 30`; E2 fails at :189 with `expected 2 to be 3`, after the premises at :185-188 pass. Exit 1 (`main-evict.txt`).
4. **My mutants.** Exact single-match replacements from `gen.mjs`, run over the 7 files plus vectorPersist.test.ts; `loaded.log` confirms each swap.
   - G6 (idle due time ignores `retryAt`): SURVIVED, 149 of 149.
   - G7 (`requestPersist` never remembers): KILLED at vectorPersist.test.ts:678 and :719.
   - G12 (`epoch++` dropped alone): KILLED at vectorRelease.test.ts:305, :335, :381, :437 and :672.
   - G13 (`persistWithOutcome` defaults to `written`): KILLED at vectorPersistOutcome.test.ts:135 and vectorRelease.test.ts:494 and :607.
5. **G6 with my extended scratch test** (the test file swapped through `vitest.swap2.config.mjs`). Fix: 1 passed. G6: fails with `expected 300004 to be 4`.
6. **M25 isolated rerun:** heap out of memory, worker exited, exit 1 (`M25.txt`).
7. **Type check.** Command: `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`. Result: `COMPLETED 11010 FILES 0 ERRORS 6 WARNINGS`. The warnings are in StudioToggleRow.svelte, two WindowedSegment harnesses and tsconfig.json, none in a changed file.
8. **Git state.** `git status --short` and `git diff` hashed before and after all runs: UNCHANGED. `git status --short --ignored -- src` lists only the 6 modified and 3 untracked files.

## Artifacts (scratch only, outside the repository)

Everything is under `C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/g2scratch/`:

- configs: `vitest.swap.config.mjs`, `vitest.swap2.config.mjs`
- `main/` (main sources)
- mutants: `gen.mjs`, `mut/G6`, `mut/G7`, `mut/G12`, `mut/G13`
- augmented test copies: `fixT/`, `G6T/`
- `M25/` (a copy of the implementer's M25 mutant)
- logs: `fix-run.txt`, `folder-run.txt`, `main-evict.txt`, `mut-G*.txt`, `fixT.txt`, `G6T.txt`, `M25.txt`, `svcheck.txt`
- `status-before.txt` and `status-after.txt`, `diff-before.txt` and `diff-after.txt`

## Open items

- S1: add the idle retry-spacing guard and show G6 killed. A targeted remediation review follows.
- E1 and E2: correct the wording in the PR body and the records, or note them as limitations.
- The device row (Note 9) is still owed by the session (MC-2713). Gate 2 does not cover it.
