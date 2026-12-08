[REJECT]

# #1447 Gate 1 round 2 (opus-reviewer, fresh): plan2.md

## Summary
Plan v2 fixes every Gate 1 round 1 finding and every advisor flag it accepted, in the body, the tests and the mutants, not only in the disposition tables. The F12a rebuttal is ACCEPTED. The 2(d) decline is sound. The F10 derived rule is consistent with MC-8522, MC-3415 and MC-9738. The MEASURE entry and its release-check marker follow the existing precedent.

It is rejected on three SUBSTANTIVE, small, plan-level findings:
1. (N1) The 32 MiB cap bounds the Lua heap but not the Worker's memory. Executed: a script holding about 10 MiB of Lua data grew the wasm linear memory to 429 MiB in 5.1 s. Left to run, the same pattern reaches wasmoon's 2 GiB build limit. That is the "memory blow-up not bounded by the hard 32 MiB cap" failure scenario of contract 3, and it reverses the reason for declining advisor flag 2(a). The fix is one extra check in a sandbox-owned allocator.
2. (N2) C11, now a CI step, fails on every correct build. wasmoon's bundled LuaFactory constructor contains the literal `https://unpkg.com/...` (node_modules/wasmoon/dist/index.js:1671), so "the worker chunk contains no `unpkg`" cannot hold.
3. (N3) I12 / MC-9738 ("a newer approvals file is never overwritten except by the restore clear") is pinned for approve and reset only. Nothing pins it for `revokeScriptApproval` or for `removeWorkspaceScriptApprovals` (workspace delete), whose v1 text "re-reads the key, applies the delta, writes" leaves the newer/corrupt case open.

No maintainer decision needs reopening. This is the second consecutive substantive rejection. The mechanism change N1 asks for is the advisor's own 2(a) recommendation plus one bound, so it is not a new direction.

## Findings

### N1 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (section 3 Memory and "No own allocator"; I6; A4, A5, A11; M4'; D rows; Risks; advisor 2(a) disposition)
Claim: the plan says the heap is "hard-capped at 32 MiB" (I6) and that "the cap stays hard in practice" (Risks). That holds for the bytes Lua's allocator counts. It does not hold for the Worker's wasm linear memory, which is what counts against the renderer (MC-9737's stated reason for the cap). dlmalloc inside the wasm module never returns memory to the system. A script that frees large blocks while pinning small strings between them leaves holes that the next, slightly larger request cannot reuse, so `memory.grow` runs again and again while Lua's live total stays small.

Evidence (execution, g1r2scratch/frag.mjs and frag2/frag3.mjs). Setup: Node v24.19.0 on Windows, wasmoon 1.16.0 from the worktree's node_modules, wasmoon's traced allocator with `setMemoryMax(32 MiB)`, and the plan's raw `luaL_loadbufferx(..., 't')` / `lua_pcallk` path. Each case runs in a fresh wasm instance, as a fresh Worker would.

| script | result | Lua used at end | linear memory start -> end | time |
|---|---|---|---|---|
| `return 2+2` | ok | 0.0 MiB | 16 -> 16 MiB | 1 ms |
| churn: one 8 MiB string replaced 60x | ok | 16.0 MiB | 16 -> 25 MiB | 1788 ms |
| 400 x (rep 1 MiB + i*4 KiB, pin a 64-byte string, drop the big one) | ok | 5.2 MiB | 16 -> 172 MiB | 2459 ms |
| same at 2 MiB + i*8 KiB | ok | 10.3 MiB | 16 -> 429 MiB | 5114 ms |
| same at 2 MiB + i*4 KiB, 4000 iterations | memory error | n/a | 16 -> 2048 MiB (639 x "Cannot enlarge memory ... limit is 2147483648") | 46434 ms |
| naive accumulator with pinned rows | ok | 23.7 MiB | 16 -> 58 MiB | 1672 ms |

How much grows is decided inside the wasm module, so it is engine-independent. Only the speed depends on the device. At 84 MiB/s on this i9, the 10 s cap allows roughly 800 MiB on desktop (Tauri, Node-server page). For the Note 9 renderer I can only infer a few hundred MiB; that is reasoning, not measured. D4 and D5 measure renderer RSS for benign shapes only, so they would not see this. The approval text "up to 32 MiB of memory" (Risks) would misstate it.

Smallest fix:
- Accept advisor flag 2(a) after all: own the allocator with `lua_setallocf` immediately after `createEngine`.
- The designer's objection was that a swapped allocator's count would start at zero. Seed the count from `engine.global.getMemoryUsed()`. Both allocators call the same `_realloc`/`_free`, so blocks allocated before the swap are freed correctly.
- The allocator refuses a growth request (`nsize > osize`) when (a) used + delta > `heapBytes`, or (b) the wasm memory size (`HEAPU8.buffer.byteLength`, read on each call) already exceeds a linear bound. Shrinks and frees always succeed. Wasm memory is then hard-bounded at the linear bound plus one request (at most `heapBytes`).
- Executed with a 128 MiB linear bound (frag2.out, frag3.out): the fragmenting script ends with status 4 at 144-150 MiB. The 8 MiB churn still finishes with linear memory at 33 MiB, and the accumulator behaves exactly as without the bound (66 MiB, refusedByBound 0).
- The bound is a technical prerequisite of MC-9731/MC-9737, not a new product trade-off (MC-091). I suggest 4x the heap cap (128 MiB). The orchestrator may ask the maintainer if it reads the number as product.
- Add:
  - A4 legs: the fragmenting fixture ends as memory-cap with wasm memory at most bound + `heapBytes`; churn and the `..` 12 MiB legs stay ok.
  - A5: replace with "allocator not installed (or count not seeded) -> `unavailable`".
  - A11: allow exactly one `lua_setallocf` in scriptSandbox.ts.
  - Mutants: linear guard removed (killed by the fragmentation leg); count not seeded (killed by a `getMemoryUsed`-equals leg).
  - Device rows: a D5 leg running the fragmentation shape on the Note 9, recording renderer RSS peak and survival.
- Correct I6 and the approval copy so they state both bounds.
- Alternative: keep the traced allocator and record this as a known limitation. Because the finding is SUBSTANTIVE, that needs a recorded maintainer acceptance (renderer memory of a few hundred MiB on the phone for up to 10 s, more on desktop) plus the same Note 9 fragmentation row.

### N2 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (section 5 C11; Required tests C11)
- C11 requires the built script worker chunk to "contain no `unpkg`".
- The worker bundles wasmoon's dist/index.js (package.json `main`). Its `LuaFactory` constructor holds ``customWasmUri = `https://unpkg.com/wasmoon@${version}/dist/glue.wasm` `` in the branch for an undefined glue location (index.js:1664-1673; `grep -c unpkg` = 1).
- The constructor is reachable (`new LuaFactory(glueLocation)`), and a minifier keeps the literal because the branch depends on a run-time argument (reasoning; no build was run).
- So the CI step is red on a correct build at C1. The likely "fix" under CI pressure is deleting the check.
- `createObjectURL` occurs 0 times in wasmoon, so that half of the check is fine.

Smallest fix:
- Drop the `unpkg` substring assertion from C11 and keep "the chunk references a `glue-*.wasm` whose SHA-256 equals the installed glue".
- Pin "no CDN" where it can be stated: an A-stage leg that `runSandbox` refuses `unavailable` for an empty or undefined glue location and never calls `new LuaFactory` without an argument (scan or spy).
- D1 (Wi-Fi off) stays the runtime proof.

### N3 SUBSTANTIVE, blocking, fix-in-this-PR, plan-level: yes (section 2; B6, B11; Mutants)
- I12 and MC-9738 say a newer file is kept. Section 2 adds refusals only to `approveScript` and the reset, and says "Nothing else writes over a newer or corrupt file except the restore clear".
- `revokeScriptApproval` and `removeWorkspaceScriptApprovals` keep v1's "re-reads the key, applies the delta, writes `'unconditional'`" (plan1b.md:70). That does not say what happens to a `v:2` or corrupt file.
- `deleteWorkspaceNow` calls the latter without a confirm about approvals. An implementation that writes a fresh v1 file holding the delta would silently replace a newer build's file (MC-350, MC-9738).
- No test or mutant covers it: B6 covers approve, B11 only "removes that workspace's approvals and keeps others'".

Smallest fix:
- Add B6/B11 legs: revoke and workspace delete over a `v:2` file and over a corrupt file leave the bytes unchanged and resolve without rejecting, and the workspace delete itself still completes.
- Add mutant M53, "workspace delete or revoke rewrites a newer file as v1", killed by those legs.

### N4 non-blocking, EDITORIAL (F10 follow-through)
- The F10 reading is consistent:
  - MC-3415 makes the restore void device approvals "so a restored workspace asks again".
  - MC-8522 keeps restored scripts inert until approved.
  - Keeping a newer file would let a later update honour pre-restore approvals of restored scripts with matching hashes.
  - MC-9738 governs reading and Approve.
- Its only cost: an older build's restore also destroys anything else a newer build put in that file. Add one forward format rule to `Agents/mc/1447-b.md`: `consent/script-approvals.json` holds only approval state a restore voids; other device-local script state uses another key. The orchestrator can then confirm F10 without a maintainer question.

### N5 non-blocking, EDITORIAL (A9 fixture margin)
- `error(string.rep('e', 15 MiB))` ends with 30.0 MiB of Lua heap used (frag.out; v1.out `usedEnd=31476431`), about 2 MiB under the cap, because the position prefix copies the string.
- A small baseline change (prelude, allowlist, arguments up to 64 KiB) turns it into memory-cap. The leg would still pass but would stop exercising the bounded error read.
- Use 8 MiB (16.0 MiB used, executed).

### N6 non-blocking, EDITORIAL (step order)
- Section 3 pushes the arguments table at step 3 and loads the user chunk at step 5. Step 6 then calls `lua_pcallk(L, 2, 2, ...)` "on runner, user function, args", which needs the order runner, function, table on the stack.
- Say so: push the table after the load, or `lua_rotate`. The cap counts from state creation either way (A5's `getMemoryMax` leg), so moving the push after `setMemoryMax` changes nothing.

### N7 non-blocking, EDITORIAL (typing)
- `_lua_tolstring`, `HEAPU8` and `HEAPU32` are used from `lua.module`. `LuaEmscriptenModule` (luawasm.d.ts:3-15) does not declare `_lua_tolstring`.
- Name a narrow typed extension, for example `{ _lua_tolstring(L: number, idx: number, lenPtr: number): number }`, so the coder does not reach for `any` (AGENTS.md trap).
- `@types/emscripten` 1.39.10 is present only under .pnpm. Stage A's `pnpm check` confirms it resolves from wasmoon's d.ts.

### N8 non-blocking, known-limitation
- T1 relies on Node type stripping and `module.registerHooks`. CI uses Node 24 (ci.yml:87, :120, :155), but package.json `engines.node` is `>=22.13.0`, which has neither by default.
- T1 should fail with a clear message on a Node without them, never skip.

### N9 non-blocking, EDITORIAL
- A caught memory error re-raised with `error(e)` (level 1) gains a position prefix and reports `lua-error`, not `memory-cap`. Executed: `status 2 script:1: not enough memory`. `error(e, 0)` gives status 4.
- The call still ends, so only the label differs. Add it next to the existing `error('not enough memory', 0)` Risks line.

### N10 non-blocking (answer to the brief: do T1 plus the browser rows prove the real built Worker?)
Partly, and adequately once N2 is fixed.
- T1 proves the core (`runSandbox`) and the real `scriptHost` over a real thread with `terminate()`. Re-executed: the designer's n1/drive.mjs gave shapes A-D killed in 3.1-3.7 ms with 0 ms CPU in the next 400 ms (n1-rerun.out). Node worker_threads is not a WebView.
- T1 does not execute `script.worker.ts`, the `?url` glue import or Vite's worker bundling. P1 (once, Stage A), D1 (once, device) and P2 (once, C2) do that.
- In CI after merge, only C11 statically pins the built chunk and asset. That is acceptable because the shell is a few lines, and the advisor's minimum repeat set re-runs D1 when the WebView, Tauri or the build pipeline changes.

### N11 non-blocking, EDITORIAL (optional)
- A pasted source starting with U+FEFF (a common editor BOM) is refused at write by the Cf rule.
- Consider stripping one leading BOM in the input field before validation; the stored rule is unchanged.

## Round 1 findings: fixed in the body?
| finding | verdict | where verified |
|---|---|---|
| F1 | fixed | section 2 (status, reset, Approve refusals), section 5 (`reservedNames`), section 6 (confirm, banner, revoke-all line); B6, B13, B14, C8, C12, U1, U2; M43-M45, M47, M50-M52. Gap N3 is new, outside F1's four items. |
| F2 | fixed | A4 12 MiB with the 2x comment, 15/16 MiB executed (re-run identical), D4 12 MiB ballast, Risks line |
| F3 | fixed by removal | no heartbeat, hook or `ready`; measure entry; D3 sampled from outside with a stated fallback |
| F4 | fixed | reader never judges built-in names; listing/UI "rename to use"; I11; B1 leg; M41 |
| F5 | fixed | S2 before S3; M46 |
| F6 | fixed | raw `luaL_loadbufferx(..., '=script', 't')`; A2 leg; M10' (mode-null message differs: `bad binary format` vs `attempt to load a binary chunk`, re-run identical) |
| F7 | fixed | raw `_lua_tolstring` with a length pointer, 4 KiB limit; A9, A11; M37 |
| F8a-e | fixed | C13, B15, A10 + M40, B8/B9 on restoreClearsFolderConsent.test.ts (file exists), C9 identifiers |
| F9 | fixed | tags via `tagged()` (a WeakMap keyed by array identity, mcp.ts:563-568, read first at :489-491 on the same array, :420/:430); `stepResultTag` is also a WeakMap (toolLoop.ts:126), so script text cannot forge a tag; C6, M49 |
| F10 | recorded as a derived rule | consistent (N4) |
| F11 | moot | the `..` 12 MiB leg finishes (re-run identical) |
| F12a | rebutted | see below |
| F12b | fixed | stage table |

## Rebuttals from the previous round
- F12a (audit `ws: null`): ACCEPTED. `derivedWs` covers only `internal:folder` and `internal:workspace` (toolAudit.ts:239). The gate passes `ws` only with a hook (toolAuthorize.ts:253). Workspace-server calls therefore also log `ws: null`, and MC-9735 amended keeps the entry shape.

## Advisor flags and declines
- Flags 1 and 3-12 and the missed insight are carried into the body, tests and mutants (sections 1-6, A2, A6, A8, A12, A13, B1, B2, D3, D8, D9, T1, C11).
- 2(a) decline: NOT SOUND any more. Its stated reason, that the count starts at zero, is removed by seeding the count; frag2 does exactly that and churn still finishes. Its conclusion, that nothing needs the allocator, is falsified by N1.
- 2(c): fixed (A4 churn leg, M5').
- 2(d) decline: SOUND. Refusals no longer end a call, so the collector pause only changes refusal counts.

## MEASURE entry and release marker
Sound.
- `installImportBench` is imported statically in store2/maintenance.ts:10 and called only inside `if (MEASURE && session !== null)` (:260-266). `MEASURE` is a module constant (measureFlag.ts:9), so the call folds and the module is tree-shaken in a normal build.
- `MEASURE_MARKERS` lives in util/checkReleaseDist.mjs:14, run in CI as `pnpm check:dist` (ci.yml:136-137). A12 plus the marker pin I13.
- The plan already says a normal build may still emit the dormant worker chunk; that is harmless.
- The open item (does the block run on the Android MEASURE APK, given it needs a store2 page and a boot session) is correctly left to the Stage A session.

## Simpler path (advisory, MC-777)
None found beyond what N1 asks. The complexity comes from the binding decisions (per-call terminable Worker, hard heap cap with pcall-recoverable refusals, device-local hash consent with restore clear). The v2 simplification (no tap, no heartbeat, no `ready`) is real. Owning the allocator is one function of about 15 lines. It replaces nothing else and closes the linear-memory class that no Lua-level rule can reach.

## Commands run
- PowerShell: listing of %TEMP%/risu-b715/1447r and its scratch folders; `git -C <worktree> log --oneline -1` (8ababbf11); `git status --short` (`?? Agents/mc/1447-replan.md`).
- Read: plan2.md (whole), gate1r1.md (whole), advisor1.md (whole), plan1b.md :83-112 plus grep hits, Agents/mc/1447-replan.md (whole), MC-8522 (1270-plan.md), MC-3415 (Maintainer-Context.md:36868-36872), v2scratch v1.mjs/v1.out/v2.out/n1.out and the n1 files, mcp.ts :486-503 and :560-574.
- Bash/Grep, read-only, in the worktree:
  - wasmoon index.js :95-124, :395-432, :515-532, :1366, :1438-1493, :1623-1673; the `unpkg` and `createObjectURL` counts; luawasm.d.ts :1-45 plus typed pushes, pcall and load.
  - maintenance.ts imports and :250-275; checkReleaseDist.mjs :1-40; measureFlag.ts :1-20; serverToolText.ts exports and :105-135; runServerTools.ts :60-80, :410-440; advertisedFor.ts (whole); utilityConversation.svelte.ts :1285-1320; toolGrants.ts :370-445; toolAudit.ts :232-244; toolAuthorize.ts :245-258; `stepResultTag` (toolLoop.ts:126).
  - ci.yml step names and Node versions; package.json type, engines and versions; vitest.config.ts head; vitest.setup.ts head; tsconfig skipLibCheck; the @types/emscripten location; the drive/tests file list.
- Execution, scratch only, Node v24.19.0 on Windows, wasmoon 1.16.0 from the worktree's node_modules (Node V8, not a WebView, no device):
  - `node g1r2scratch/frag.mjs <worktree>` -> frag.out (10 cases, all listed in N1, N5, N9).
  - `node g1r2scratch/frag2.mjs <worktree>` -> frag2.out (5 cases).
  - `node g1r2scratch/frag3.mjs <worktree>` -> frag3.out (frag2 with the slow-step shape; 5 result lines plus 639 Emscripten "Cannot enlarge memory" lines).
  - `node v2scratch/n1/drive.mjs` -> g1r2scratch/n1-rerun.out (6 cases, consistent with n1.out).
  - `node v2scratch/v1.mjs <worktree>` -> g1r2scratch/v1-rerun.out (27 lines); outcomes are identical to the designer's v1.out once the used-memory suffix is stripped (`diff` exit 0).
- Not run: Vitest, pnpm, any build, any browser or device, any repository write.

## Artifacts
- C:/Users/yor42/AppData/Local/Temp/risu-b715/1447r/g1r2scratch/frag.mjs, frag.out, frag2.mjs, frag2.out, frag3.mjs, frag3.out, n1-rerun.out, v1-rerun.out (scratch, mine).
- This file. No repository writes.
