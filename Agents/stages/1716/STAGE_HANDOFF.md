# #1716 TL-2 stage handoff (single stage), 2026-12-12

## Completed
- Branch `claude/1716` (one PR, closes #1716). Code commits: `789aa59ea` (TL-2: release trigger Lua after 5 idle minutes, with the wasmoon globals cleanup) and `23c5817e8` (Gate 2 r1 editorial and the TT8d test), followed by this records commit. The PR body cites the rebased HEAD.
- Tier 2, critical lifecycle contract: investigation (`gates/inv1.md`), designer plan v5 (`PLAN.md`), Gate 1 r1 to r4 with one senior-advisor escalation and an edit-only check of v5 (MC-10696), implementation, Gate 2 r1 by a fresh opus-reviewer (`gates/gate2r1.md`, `[EDITORIAL]`, remediated in `23c5817e8`), Note 9 rows DR1 to DR3 (`device-rows.md`, all pass).

## Decisions
MC-10690 (investigate first), MC-10691 (globals reset accepted, OQ-D), MC-10692 (build with the globals cleanup; Note 9 confirms before merge), MC-10693 (5 idle minutes), MC-10694 (CDP on device sessions without a per-run ask, relayed by lane A), MC-10695 (pass line: at least half), MC-10696 (Gate 1 closes after r4). All in `Agents/mc/1716.md`; MC-10697 to MC-10699 unused.

## Mechanism (as built)
- `runScripted` counts Lua calls in flight (`luaCallsInFlight`, increment at the first statement of the Lua path, decrement once in the outermost `finally`). When the count returns to 0 with a factory present, a 5-minute timer (`LUA_IDLE_RELEASE_MS`) is armed; `releaseIdleLua` runs synchronously, declines while a call is in flight, closes every `lua` engine state, drops the factory and removes the `globalThis` accessors the wasmoon glue added during the build (`luaWasmGlobals.ts`). `luaFactoryPromise` is never cleared, so the next build stays single-flight. Trigger order and script-visible call order are unchanged; a release resets Lua globals as a reload does (MC-10691).
- Why the globals cleanup: wasmoon 1.16.0's Emscripten glue defines about 118 accessor getters on `globalThis` whose closures retain the module, so dropping the factory alone frees nothing (inv1; TL-1's L3 row).

## Changed files
- `src/ts/process/scriptings.ts` (counter, timer, release, build capture, MEASURE meter `release()` and `moduleRef()`; `runScripted`'s body kept at its original indentation, so the diff is +76/-17)
- `src/ts/process/luaWasmGlobals.ts` (new) and `src/ts/process/luaWasmGlobals.test.ts` (new)
- `src/ts/process/scriptings.engineCache.test.ts`, `src/ts/process/tests/scriptings.luaMemory.test.ts`, `src/ts/process/tests/scriptings.chatReaders.test.ts`
- `Agents/mc/1716.md`, `Agents/stages/1716/**`

## Tests and evidence
- Targeted: `scriptings.engineCache.test.ts` 23/23 after remediation; MNEG (counter below zero) is killed by TT8d only. Red on base and mutants per invariant: `gates/gate2r1.md`. The reviewer re-ran both on `789aa59ea`'s exact tree (12 TL-2 tests red on base; every plan mutant named in its brief killed: MT1-MT7, MT9-MT12d, MT13, MT14a-c, MT-I3); those runs supersede the implementation report's pre-rebase snapshot (E3). `23c5817e8` changes only a test comment (E1) and adds TT8d (E2).
- Full run of the touched directories (via the whole suite, 889 files): 4 failures: `scriptings.chatReaders.test.ts` golden parity ("long body only seed 0") under full-suite load (a file this PR touches, but not the test it added), and three timeouts in Studio and MCP tests outside the change. `scriptings.chatReaders.test.ts` passes alone on the branch (79/79) and on base (78/78). CI's sharded run is the authority.
- `pnpm check`: 0 errors (9 warnings, all outside the change).
- Note 9 (`device-rows.md`): DR1 median renderer PSS fall 68.0 MiB on ALLOC1715 (bar 33.6 MiB) and 11.5 MiB on HEAVY1462 (bar 7.0 MiB), PASS on both cards (MC-10695); DR2 re-entry B1 to B5 pass 6/6; DR3 natural release at T0 + 297 s, re-entry pass; D1 soft natural return: about 18 MiB lower at first-`null` + 120 s without a forced GC (when within those 120 s not measured).

## Known limitations (accepted in the gates)
- R1, R2, R9 as in `PLAN.md` "Risks and trade-offs".
- D1: DR1's reads follow a forced GC; DR3's single natural reading is soft.
- D2: timers in a backgrounded WebView are unmeasured (Android may throttle them, so the release can come late). A possible maintainer follow-up, not in this PR.
- D5: a future wasmoon that splits its accessor definitions between the synchronous and the deferred window would silently lose the cleanup (no breakage, no memory return). The lockfile pins 1.16.0; a wasmoon upgrade re-runs DR1.

## Leftovers
- `scriptings.chatReaders.test.ts` golden parity ("long body only seed N: expected 'undefined' to be 'string'") fails on this session's PC on origin/main 746033085 as well (2/2 runs alone, CPU idle) and on the rebased branch (3/3 alone); the log shows "trigger script stopped: ran too long", #1718's `LUA_CALL_BUDGET_MS = 5000`. Main's CI passed on that same commit, so the failure is local to this machine's speed, not caused by this PR. Earlier in the session the file passed alone on both. A follow-up ticket if CI ever shows it.
- Workflow incidents (session tooling, no code impact): a lease token was lost twice because a write put the key file's path into a file named after the token (both stray files deleted; other sessions' checkouts show the same pattern); the build lease of this session expired by its TTL instead of a release; device attempts 1 and 2 stopped on scratch-script defects (a Korean first-run wizard and a fixed 30-message chat window), both fixed and rerun.
- D2 follow-up for the maintainer (see above).

## Next stage
None; the PR is the single stage. Lane A merges after green CI (MC-4189).
