[EDITORIAL]

# #1447 Stage A, Gate 2 round 2 (opus-reviewer, fresh), [workflow-dispatch:1447a-g2r2]

## Summary

Changed contract re-checked: the memory containment of the script sandbox (MC-9731: 32 MiB counted Lua heap and 128 MiB linear memory, enforced by one sandbox allocator, refusals recoverable) and the 1 MiB input ceiling. The fix closes round-1 Finding 1. I executed both parts of the new reproducer against the pre-fix `scriptSandbox.ts`, and both fail there on the intended defect: the A14(4) stub row gets 8192 where 0 is expected, and the A4 concat leg gets `refusedHeap` 0 while emscripten prints "Cannot enlarge memory, requested 2236692488 bytes". On the fixed code both pass. The unsigned conversion leaves the free path, the shrink path, the count and `blockClass` correct within the contract. The fixes for Findings 2, 4 and 5 are correct, and my mutants kill each of them. No SUBSTANTIVE finding.

One editorial item is not closed. Finding 3's comment fix doubled the clause instead of rewording it (scriptSandbox.ts:54). The implementer's hand-back (coder4-result.md, item 3) says the comment now reads "Test-only seams: the production Worker shell never passes them."; that statement is false.

Snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/1447-stage-a, HEAD 2afae710e, `git status --short` = 2 M (maintenance.ts, checkReleaseDist.mjs) + 2 ?? (Agents/Tools/lua-worker/, src/ts/process/mcp/script/), unchanged before and after my runs. The rem1-before copies of the 6 fix files match stageA-hashes.txt (the round-1 reviewed snapshot). In src/ts/process/mcp/script/** only those 6 files differ from that list. My own `git diff --no-index` of rem1-before against the worktree is line-identical to rem1-fix.diff (one trailing blank line differs).

## Round-1 findings disposition

1. CLOSED. `fn` now takes `osizeRaw`/`nsizeRaw` and applies `>>> 0` to both before any branch (scriptSandbox.ts:132-135).
   - Free (`nsize === 0`): `stats.used -= osize` now subtracts the unsigned size. With a null `ptr`, `osize` is a small type tag and the conversion does not change it.
   - Shrink: `delta = nsize - osize` is negative for both unsigned values, so the call is never refused. It goes to `_realloc(ptr, blockClass(nsize))`, and the count drops by the Lua size difference.
   - Growth ≥ 2^31: `delta > 0`, so `growthRefusal` sees it. The heap rule refuses it first, because `used + delta` exceeds 32 MiB. `blockClass` is never reached for it, but it would be correct anyway: `n = 2^31` gives `2^31`, and `2^31 < n ≤ 2^32-1` gives `2^32` (`Math.clz32(n-1) = 0`).
   - Count: the count stays in Lua's sizes. Values below 2^31 do not change, so the A5(a) exact-equality leg still passes (folder run below).
   - Executed probe on the fixed code: 140 x 15 MiB concat gives `memory` with `refusedHeap 2`, `refusedLinear 0`, `linearBytes 34734080`, and no "Cannot enlarge memory" line. The same concat inside `pcall` returns `false:not enough memory:15728640`, so the refusal is recoverable and `s` survives (keyedge.out).
   - Reproducer red on pre-fix, verified myself: scratch copy `mut/pre-sandbox`, which is the current tests plus rem1-before\scriptSandbox.ts. The A14(4) row fails with "expected 8192 to be +0". The A4 leg fails with "expected 0 to be greater than or equal to 1", and emscripten logs "Cannot enlarge memory, requested 2236692488 bytes, but the limit is 2147483648 bytes!". Both pass on the current code.
   - Mutant M2 (`nsizeRaw | 0`, the same as the pre-fix code) is killed by both rows. Mutant M1 (only `osize` left signed) survives. It is equivalent under the contract: an `osize` of 2^31 or more needs a granted block of 2 GiB or more, which the 32 MiB heap rule excludes.
2. CLOSED. Each key is counted into the same total: a length pre-check, then its UTF-8 bytes (scriptSandbox.ts:199-203).
   - Executed (keyedge.out): with an empty source, a key of exactly 1 048 576 bytes now runs without a trap (`bad-result nil`, the empty-source result). A key of 1 048 577 bytes, and a key of (MIB/2+1) two-byte characters, are refused as "script input is too large". The stack trap round 1 saw at about 1 049 023 bytes can no longer be reached.
   - The "at the input ceiling" leg still sums to exactly 1 MiB: 2 + (MIB-3) bytes of source plus 1 key byte. Test gap: New finding 2.
3. NOT CLOSED (EDITORIAL). See New finding 1.
4. CLOSED. `job.resolve` is a wrapper that calls `signal?.removeEventListener('abort', onAbort)` before it resolves (scriptHost.ts:201-209). Every `finish` ending goes through `job.resolve`. The queued-abort branch resolves directly, and the `{ once: true }` listener has already been removed by then. The early-abort branch adds no listener. `onAbort` refers to `job` only after `job` is initialised, because the listener is added after the declaration. Mutant M5 (no removal) is killed by "A10 the abort listener is removed when the call finishes".
5. CLOSED. `portFactory()` is wrapped in try/catch, and the catch calls `finish(refused('unavailable'))` (scriptHost.ts:155-160). `finish` resolves the call, clears `busy` and pumps the queue; `port` is still null, so no terminate runs. Mutant M6 (no try/catch) and mutant M7 (the catch resolves but skips `finish`, so `busy` stays set) are both killed by "A10 a port factory that throws ends that call unavailable and the next queued call runs".
6. Record item, outside the fix's scope. It still has to go into the stage handoff (Vite emits the unreferenced `script.worker-*.js`).

Rebuttals from the previous round: none were made.

## New findings

1. EDITORIAL, fix-in-this-PR (wording), plan-level: no. scriptSandbox.ts:54 reads `/** Test-only seams: the production Worker shell never passes them; the production Worker shell never passes them. */`. The clause is doubled. It should read `/** Test-only seams: the production Worker shell never passes them. */`. The hand-back's item 3 misstates the file.
2. EDITORIAL, known-limitation or optional fix-in-this-PR (test coverage), plan-level: no. No leg checks that a key's bytes count toward the 1 MiB total. Mutant M3 drops `total += encoder.encode(key).length` but keeps the `key.length > INPUT_BYTES_MAX` check, and it survives the glue suite. The only key leg uses a key above 1 MiB, which the length check alone refuses. The fix behaves correctly (executed above). A row in the `bad` table closes the gap, for example a source of 600 KiB with a key of 600 KiB and a boolean value.
3. EDITORIAL, wording, plan-level: no. The `CONCAT_2GIB` doc comment in luaFixtures.ts says "the 2.1 GB result". The result is 140 x 15 MiB = 2 202 009 600 bytes, about 2.2 GB or 2.05 GiB. The test name "more than 2 GiB" is correct.

Observation, not a finding: `caps` are only checked to be positive safe integers. If a caller passed a heap cap above 2 GiB and a linear cap of about 4 GiB or more, a granted request of 2^31 bytes or more would call `_realloc(ptr, 2^32)`, and that wraps to 0 in the i32 parameter. The contract fixes the caps at 32 MiB and 128 MiB, and the fix does not make this reachable, so I raise it only as a note. C1 should pass those constant caps.

No new defect from the fix: the comments state invariants, not history; there is no repository line number, no `any`, and no new `unknown`. The 6 fix files are LF-only, as the new files were.

## Evidence

Windows 11, Node v24.19.0, wasmoon 1.16.0, vitest 4.1.12, snapshot as in Summary. Every run is executed evidence. The analysis of the free, shrink and `blockClass` paths is reasoning over source, checked against the executed probe and the folder run.

- `node node_modules/vitest/vitest.mjs run src/ts/process/mcp/script` (worktree): EXIT 0, 8 files, 187 tests passed (g2r2scratch/vitest-folder.out).
- `mutants.ps1`: scratch copies of the script folder plus serverToolText.ts and mcplib.ts, with a node_modules junction to the worktree and a minimal vitest config. The worktree was never mutated. The file filter fell through for single-file runs, so most runs covered all 8 files. Every copy also fails the same 2 scriptMeasure.test.ts legs ("only caller ... maintenance.ts", "a build without it passes"), because the copy has no `src/ts/storage` or `util/`. These are environment failures, not kills, as in round 1.
  - post (current code): EXIT 0, 5 files, 163/163 tests.
  - pre-sandbox: EXIT 1. Beyond the 2 environment failures, the A14(4) unsigned row, the A4 concat leg and the key leg fail.
  - M1 (osize signed): survives; equivalent under the contract.
  - M2 (`| 0`): killed by A14(4) and A4 concat.
  - M3 (no key byte count): survives (New finding 2).
  - M4 (no key handling at all): killed by the key leg.
  - M5 (no listener removal): killed.
  - M6 (no factory catch): killed.
  - M7 (catch without finish): killed.
- `node keyedge.mjs` (imports the worktree's scriptSandbox.ts read-only): EXIT 0. Results as quoted under Findings 1 and 2 (keyedge.out).
- `$env:NODE_OPTIONS='--max-old-space-size=8192'; node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --threshold error` (worktree): EXIT 0, "COMPLETED 11021 FILES 0 ERRORS 6 WARNINGS 4 FILES_WITH_PROBLEMS", the same as round 1.
- Hash comparison (Get-FileHash, 12-character prefix) of the current files and the rem1-before copies against stageA-hashes.txt: the before copies match, and only the 6 fix files differ in src. Agents/Tools/lua-worker README.md and pc-run.mjs differ as in round 1 (P1 work, not judged here).

## Open items

- Fix the doubled comment (New finding 1). Re-verifying it needs only a diff check, not another gate round.
- Optional: add the key-sum row (New finding 2) and correct the fixture wording (New finding 3).
- Stage handoff: round-1 Finding 6 and D-pre (C-4) are still to be recorded.

## Artifacts (all outside the repository)

C:\Users\yor42\AppData\Local\Temp\risu-b715\1447a\g2r2scratch\:
- scripts and outputs: mutants.ps1, keyedge.mjs, keyedge.out, vitest-folder.out, svelte-check.out, fix-now.diff
- mutant copies: mut\{post,pre-sandbox,M1-nsize-only-osize-signed,M2-nsize-bitor,M3-no-key-count,M4-no-key-count-no-len,M5-no-remove-listener,M6-no-factory-catch,M7-catch-no-finish}\ and mut\*.out

Each mut\* folder has a `node_modules` junction to the worktree's node_modules. Remove only the junction link, never recursively through it.
