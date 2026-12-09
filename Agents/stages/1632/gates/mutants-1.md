STATUS: SURVIVORS (1 literal survivor, M34 as worded; equivalent given the shipped try/catch; M34b kills the intended defect)

# #1632 mutant run 1

## Summary
- 25 scratch mutants generated (24 plan mutants M12-M15, M17a/b, M18a/b, M19-M30, M32-M34 incl. M34b variant, plus sanity S0). M16 and M31 do not exist in the plan list.
- KILLED: all except M34. M25 killed by a worker crash (heap exhaustion), see below.
- M34 as worded (non-null assertion lookup, try/catch of the shipped `endUse` kept) SURVIVES: 105/105 pass. Reason: the shipped `endUse` wraps its body in try/catch, so the throw the plan expects at the core's finally is swallowed; the observable state (record already gone after a discard) is the same. Treated as an equivalent mutant given the catch. M34b (same plus try/catch removed, the plan's described defect) is KILLED at vectorPersistLifecycle.test.ts:222 (`expected undefined to be 'building'`). Note the plan text assumed no catch; the catch is a deviation that weakens what M34 can prove. The M34b kill shows the test guards the throw reaching `runChroMemorySafely`, not the lookup style itself.

## Method
- Scratch only: C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/mutscratch/ (gen.mjs builds mutants by exact single-match string replacement on an LF copy of the worktree source, writing mut/<ID>/shadow.ts or vectorPersist.ts; vitest.mut.config.mjs spreads the worktree vitest.config.ts and adds a pre-enforce plugin whose `load` hook returns the mutant text for the real chroMemory module path when env MUT_ID is set, server.fs.strict false; run.sh runs it; logs in out/<ID>.log; failing lines in fail-lines.txt).
- Command per mutant: `MUT_ID=<id> node <worktree>/node_modules/vitest/vitest.mjs run --root <worktree> --config <scratch>/vitest.mut.config.mjs` over 7 files: vectorPersistOutcome, vectorRelease, vectorEvict, vectorPersistLifecycle, hybrid, hybridIndexer, vectorPrefetch (the last because M12 names it). Not pnpm.
- Alias check: every run logged the swapped file to mut/<ID>/loaded.log (shadow.ts or vectorPersist.ts). Sanity mutant S0 (throw at shadow.ts load) makes the shadow-importing files fail with "SANITY-MUTANT" (exit 1), so the swap takes effect.
- Baseline (unmutated, same config): 7 files, 105 tests passed, exit 0.
- Worktree source never edited; the mutated copies live only in scratch.

## Per mutant (change; failing tests with first failing assertion line; verdict)
All failing tests are in src/ts/process/memory/chroMemory/tests/. Test titles are the repository ones (prefix "guard:" is the repo's label, kept as is).
- M12 exit release of used stores (`prefetchOnly.delete` result ignored): vectorPrefetch "guard: a prefetch a send already used survives the chat's release" (:117 expected 0 to be 1); vectorRelease "leaving a chat keeps a used store..." (:231). KILLED.
- M13 attempt queues persist, disposes, deletes without await (main behaviour): vectorEvict E1 (:172, 29 vs 30) and E2 (:189, 2 vs 3); vectorPersistLifecycle "a chat pushed out of the two held stores persists what it held before its store is disposed" (:304); 6+ vectorRelease cases (:297, :330, :366, :377, :434 ...). KILLED.
- M14 `endUse` no `lastUse` update: vectorRelease :240, :273, :305, :335, :381, :437; hybridIndexer G-idx-err auth body (:278). KILLED.
- M15 beginUse keeps timer; fire and accept ignore holds: vectorRelease "a send that holds the key blocks the release however long it takes" (:267). KILLED.
- M17a no `epoch++`, accept ignores holds: vectorRelease :305, :335, :381, :437, :672 (5 tests, incl. "send during a held release reuses the live store" both slot forms). KILLED.
- M17b denseStoreFor builds a fresh store while the key's attempt is in flight: vectorEvict E1 (:172), E2 (:189); vectorRelease :330, :434, :667. KILLED.
- M18a accept rule accepts `not-persisted: gated`: vectorRelease :459, :477 (hidden page and persist hold cases). KILLED.
- M18b `persistWithOutcome` maps deferred to written: vectorPersistOutcome :103, :116 (expected written to equal not-persisted); vectorRelease :459, :477, :632. KILLED.
- M19 dispose before `persistWithOutcome`: 19 failures: vectorEvict :172, :188; vectorPersistLifecycle :304; vectorRelease :297, :326, :346, :364, :377, :404, :432 ... KILLED.
- M20 `denseStores.delete` before the await: hybrid.test.ts :410; vectorEvict :172, :189; vectorPersistLifecycle :303; vectorRelease :297, :330, :345, :366, :377, :411. KILLED.
- M21 `slot.dense` not cleared on accept: vectorRelease :350 (expected 0 to be 30), :411, :718. KILLED.
- M22 no post-outcome `writeCount` check: vectorRelease :540 "a vector write during the release cancels it and moves the due time". KILLED (single test).
- M23 due ignores `lastWriteAt`: vectorRelease :240, :267, :288, :540. KILLED.
- M24 `requestPersist` adapter remembers conflicts: vectorPersistOutcome :284 (C4 guard, [5,6,2] vs [3,4,2]). KILLED (single test).
- M25 evicting attempt continues at once after not-persisted, no timer: the vitest worker running the vectorRelease file died ("node::OnFatalError", "Worker exited unexpectedly") inside the 120 s wall-clock limit, taking its 21 tests with it (84 of 105 passed, 6 of 7 files passed). Kill by crash/hang, accepted by the plan. Which exact test spun was not isolated (no per-test output after the crash); file attribution is by elimination (21 missing tests = vectorRelease). KILLED (crash). No stray processes left (remaining node processes belong to other sessions).
- M26 fire re-arms full N from the fire: vectorRelease :292, :570, :652. KILLED.
- M27 clean path always taken: 18 failures: vectorEvict :172, :189; vectorPersistLifecycle :304; vectorRelease :297, :326, :347, :364, :377, :432 ... KILLED.
- M28 clean path removed: vectorRelease :652 "a clean store is released on a hidden page without any store I/O" (single test). KILLED.
- M29 beginUse does not clear `evict`: vectorRelease :672 "a use cancels an eviction and the cap marks another chat instead" (single test). KILLED.
- M30 accept rule accepts `not-persisted: failed`: vectorRelease :494 and :607. KILLED.
- M32 `persistWithOutcome` runs `runPersist` directly, not on the chain: vectorPersistOutcome :109, :120, :136, :257; vectorRelease :464, :482, :582. KILLED.
- M33 clean-path accept neither disposes nor clears `slot.dense`: 11 failures, vectorRelease :246, :276, :292, :311, :467, :485, :593, :640, :652, :674, :711 (includes the A10m/A10k disposed checks). KILLED.
- M34 non-null-assert lookup, catch kept: 105 passed. SURVIVED (equivalent given the catch, see Summary).
- M34b M34 with the try/catch removed: vectorPersistLifecycle "a chat discarded while the send waits is served nothing" (:222 expected undefined to be 'building'). KILLED.

## Coverage limits and notes
- Single-test kills (M22, M24, M28, M29) rely on one test; M15 likewise (one test).
- Mutants applied one at a time; no combined mutants. Equivalence of M34 reasoned from the source, not proven by a further test.
- Vitest ran only the 7 files above, not the wider chroMemory folder.

## Post-run checks
- `git -C <worktree> status --short` after all runs equals the stated set exactly (6 M files, 5 ?? entries; 11 lines).
- No file under node_modules or the worktree was edited by me. Monaco `_patch__` files were not inspected beyond that; no tooling of mine writes there.
