[EDITORIAL]

# Gate 2 review: #2471 re-port of the Svelte state-link patch onto svelte 5.61.1

Reviewer: opus-reviewer (fresh, independent; dispatch 2471-g2). Read-only in the repository; scratch only under `%TEMP%\d2471\g2\`.

## Summary

- Changed critical contract: dirty-tracking dependency (the patched proxy's write hook and parent links that `dbWriteHook.ts` uses to mark saves). Failure scenarios checked: a wrong re-port under-reports a real write so an edit is never saved; the rename or pin leaves a broken reference.
- No SUBSTANTIVE finding. The patch is carried over hunk for hunk. I diffed pristine 5.57.3 against the patched 5.57.3 file, and pristine 5.61.1 against the patched 5.61.1 file, then compared the two diffs. They differ only in the header version and year, `PATCH_ID`, and the C2 context lines (`initial_source` and `unchecked_set` in place of `source(undefined)` and `set`). Nothing else in either runtime file is changed.
- The plugin pins (version 5.61.1 and both SHA-256 values) match the installed originals. The reference rename is COMPLETE. The lock churn is only svelte, devalue and esrap plus peer-suffix rewrites. The dependabot ignore entry is correct.
- Tests: the targeted run passes (7 files, 146 tests, exit 0). `pnpm check` passes (0 errors, 9 warnings). The new T3 to T5 tests also pass on main's svelte 5.57.3 runtime (7/7), which gives the parity the plan asked for and the coder did not run.
- Six of my eight scratch mutants are killed. Two survive:
  - Ml (the has-trap link site removed): a coverage gap that was already there before this change, listed under improvements.
  - Mn (adoption on the untouched path): effectively equivalent; see E2.
- Two EDITORIAL findings, both about test wording or scope (E1, E2).

## Findings

### E1 EDITORIAL: the second half of PT-UNTOUCHED "a primitive written over its own value…" does not test an untouched key

The describe block says it covers "keys that were never read". `state.x = 1` does take the untouched branch: it creates the source and reports nothing. The following `state.x = 2` then hits the existing source, which is the C3 branch, not C2.

Executed:
- Under my mutant Mc (C3 compares after the store) this test fails.
- Under an untouched-branch mutant (M1 in the plan) only its first assertion is exercised.

The test is still a valid guard. Its title and the describe comment overclaim. Correction: write the different value to a second, never-read key (`$state({ x: 1, y: 1 })`, `state.y = 2` → `['0:y']`), or say that the second write takes the existing-source branch.

### E2 EDITORIAL: PT-REPLACE-ARRAY-UNTOUCHED cannot see the "own record" property its title claims

Mutant Mn adopts the `initial_source` old proxy's record onto the fresh array on the untouched path. It passes all 140 tests, T5 included. The shared record would belong to a proxy that nothing outside a fork can reach. So the mutant is effectively equivalent, and no reachable test can tell it apart.

What T5 actually guards is this: the fresh array is linked under its key with no extra link, and two replaced keys get distinct records. Correction: retitle T5 along those lines. Do not add a guard. This matches Gate 1 E1, which said T5 does not kill M8.

## Checks requested by the brief

### Patch hunks vs pristine originals (executed)

- Pristine inputs, checked by hash:
  - worktree `node_modules/svelte` → `.pnpm/svelte@5.61.1_@typescript-eslint+types@8.58.0`, version 5.61.1; `proxy.js` = `987e0670…776a`, `index.js` = `3530eb47…4bc8`;
  - main checkout `node_modules/svelte` 5.57.3; `proxy.js` = `ce6032b1…6bfa`, `index.js` = `5b16e981…23a9`.
- The old patched file is `git show 52792c0ec:patches/svelte-5.57.3/proxy.js`, blob `9c8d6f9ef`.
- Diffs generated: `g2\patch-old-proxy.diff` (pristine 5.57.3 → old patch) and `g2\patch-new-proxy.diff` (pristine 5.61.1 → new patch), and the same pair for `index.js`. `Compare-Object` was run over the hunk bodies with the `@@` headers removed.
- `proxy.js`: P0 to P6 are all present and textually identical. The only differences:
  - header line (`5.61.1`, `2016-2026`, which matches 5.61.1 `LICENSE.md`);
  - `PATCH_ID 'risu-proxy-patch svelte@5.61.1 r1'`;
  - C2 context.
- The 5.61.1 diff removes only three upstream lines: `return new Proxy(`, `});`, and `unchecked_set(s, proxy(value));`, which becomes `stored = proxy(value); unchecked_set(s, stored);`. No other upstream line is changed.
- `index.js`: only the two header lines and the RISU PATCH export line, placed after upstream's `push_renderer`/`cross` exports.
- C1: the order is `initial_source`, then `var self; var link_key`, then `return (self = new Proxy(`. Correct.
- C2: `changed = !has || !Object.is(target[prop], value)` comes before `initial_source`. Then `stored = proxy(value); unchecked_set(s, stored)`. Correct: the comparison is against the raw old value, and the old proxy gets no record or link.
- C3: `has = batch_value(s) …` (upstream), then `adopt_record` on `s.v`, then `changed = !Object.is(s.v, p)`, `stored = p`, `unchecked_set(s, p)`. Correct.
- `deleteProperty`: `existed` is read after `check_mutation` and `sources.get`, and before `initial_source`. The hook comes after the store. Correct.
- Write-time interaction, re-read from 5.61.1 `reactivity/sources.js` (`check_mutation`, `unchecked_set`, `internal_set`): every proxy trap checks `version` first, so a rejected write throws before any patch line runs. This agrees with Gate 1's trace of `capture` and `apply`; I did not re-trace `batch.js`.

### Plugin pins (executed)

- `PINNED_VERSION = '5.61.1'`. `ORIGINAL_SHA256` equals the installed original hashes above.
- LH1 builds its fake trees from the installed originals, so it re-proves the hashes on every run, and it passed in the targeted run.

### References (executed)

- Query 1: `git grep -n -I -E '5\.57\.3|svelte-5\.57|risu-proxy-patch|patches/svelte'`, excluding `pnpm-lock.yaml`, `Agents` and `docs/design`. 17 hits. Every hit names 5.61.1 (`.gitattributes`, `dependabot.yml`, `proxy.js`, 4 storage sources, 3 tests, `vite.config.ts` ×2, `vitest.config.ts`). Zero old-version hits.
- Query 2: `Agents/Tools`. 7 hits, all in the 4 edited files, all 5.61.1. The `approve-eval` jsonl numeric data was excluded as unrelated.
- Query 3: `docs/design` `5\.57`. 6 hits: the dated `studio/*` specs, correctly left alone, and a colour row in `DESIGN_PHILOSOPHY.md` (unrelated).
- Status: COMPLETE for tracked files. Historical `Agents/**` records (Findings, Decision-Index) were left alone on purpose.

### package.json, lock, dependabot (executed)

- `package.json`: the only change is `"svelte": "5.61.1"`.
- Lock: importer specifier `5.61.1`; package `svelte@5.61.1`, integrity `sha512-2YU/U7NO…`, which matches the plan; `devalue` 5.9.4 → 6.0.4 and `esrap` 2.4.0 → 2.4.2 (svelte's own dependencies); every other hunk is a peer-suffix rewrite (`svelte@5.57.3(...)` → `svelte@5.61.1(...)`). No unrelated churn.
- `dependabot.yml`: `- dependency-name: svelte` added under npm `ignore`, with a comment. The YAML structure is valid by inspection.

### Line endings (executed)

- `git ls-files --eol`: the three patch files are `i/lf w/lf attr/text eol=lf`, 0 CR bytes. The CRLF working files have equal CR and LF counts, so their endings are consistent.
- `.github/dependabot.yml` is `w/mixed` in this worktree: the two new lines are CRLF in a file that was LF. Its index is LF and `core.autocrlf=true`. The normalized `git diff` contains 0 CR bytes, so the committed blob is clean.
- `git diff --check` exits 0.
- This is not a finding. Optionally rewrite the two lines as LF before staging.

### Comments (read)

- The `dbWriteHook.ts` known-limit sentence (fork commit, pending or discarded fork) states an invariant and reflects Gate 1 E3. It contains no investigation history and no line numbers.
- The DELDERIVED retitle and the LITERALS comment are accurate:
  - the targeted run passes DELDERIVED (raw equals hooked);
  - the claim that the literal is the stock value rests on the coder's executed stock derivation plus source reasoning: with no hook registered, the patch adds nothing before `check_mutation` in `deleteProperty`.
  - I did not re-run stock.

### Tests and mutants (executed)

Targeted run, from the worktree:

- Command: `node node_modules/vitest/vitest.mjs run src/ts/storage/tests/svelte src/ts/storage/tests/dbWriteHook`
- Result: exit 0; 7 files, 146 tests passed.
- Files: `svelteStatePatch`, `svelteProxyPatchPlugin`, and `dbWriteHook{,.alias,.gc,.prop,.retention}`.

`pnpm check` (`NODE_OPTIONS=--max-old-space-size=8192`): exit 0; 12291 files, 0 errors, 9 warnings (existing `state_referenced_locally` and tsconfig overwrite warnings).

Parity on 5.57.3:
- The main checkout's `vitest.config.ts` (HEAD `b0050d0af`) was used with `node_modules` svelte 5.57.3 and `patches/svelte-5.57.3`. `git diff 52792c0ec b0050d0af` over `patches`, `vitest.config.ts`, `svelteStatePatch.ts`, `package.json` and the lock is empty, so these inputs equal the base.
- A scratch copy of the new PT-UNTOUCHED, PT-UNSAFE and PT-REPLACE-ARRAY-UNTOUCHED tests passes 7/7.
- These tests are therefore compatibility guards, as the plan classed them, and pre/post parity holds.

Scratch mutants of the worktree's patched `proxy.js`, served by a `pre` load plugin in place of the repository plugin. Each run covered `svelteStatePatch` and `dbWriteHook*` (6 files, 140 tests); base 140/140.

| Mutant | Change | Result |
|---|---|---|
| Mc | C3 `changed` computed after `unchecked_set` | killed (61 fail, including PT-UNTOUCHED truncation and same-value) |
| Mf | C2 "theirs" store line: `stored` stays undefined, new value never linked | killed (41 fail, including T3 object key, T3 array index, T5) |
| Mk | get-trap link site removed | killed (101 fail) |
| Ml | has-trap link site removed | SURVIVES (140 pass); see improvements |
| Mi | `existed` ignores untouched keys | killed (3: T3 delete, C4, C4b) |
| Mm | C2 `changed` compared against `s.v` after the store | killed (42 fail) |
| Mn | C2 adopts the `initial_source` old proxy's record | SURVIVES (140 pass); effectively equivalent; E2 |

- Ml probe (`g2\probe\hasLink.g2.svelte.test.ts`): `'box' in state` inside an effect, then a read of `state.box`, then an assertion that the record links under `box`. It passes on base and fails under Ml.
- I did not re-run the coder's M4, M5, M6, M7a or M7b. Gate 1 and the coder report kills for M4, M5 and M8; the coder reports kills for M6 and M7 (not re-executed).

Repository untouched: `git status --short` in the worktree is identical before and after my runs. Vite caches were set to scratch.

## Rebuttals from the previous round

None. This is the first Gate 2 round.

## Maintainer questions

None new. The plan's O3 (device rows D1 PC production and D2 Note 9 as gating, MC-350/MC-1337) and O4 (proving the upstream "effects stop after an unrelated throw" fix) were not settled in the brief.
- The coder did not run D1 or D2.
- The pre-merge checklist needs every gating device row PASS or waived.
- The session should ask O3 if it has not already.

## Non-blocking improvements (advisory)

- Has-trap link guard:
  - Gap: no test in the storage suites fails when the has-trap `link_state_child` site is dropped (Ml). The gap predates this change, and the hunk is byte-preserved here.
  - Benefit: a future re-port that loses that hunk would be caught.
  - Cost: one ~10-line PT test (my probe `g2\probe\hasLink.g2.svelte.test.ts` is a ready template).
- Staging reminder:
  - The index holds the renames as `RM`: the staged blobs are still the 5.57.3 bytes under the 5.61.1 names.
  - The committing session must stage the working-copy contents of `patches/svelte-5.61.1/*` by name.
- O5 (`patches/svelte-5.61.1/README.md` upgrade checklist) is still optional. The diff-of-diffs procedure above (pristine→patched for both versions, compared with hunk headers removed) is the cheapest mechanical check for the next bump.

## Evidence snapshot

- Worktree `C:\Projects\RisuAI\.claude\worktrees\svelte`, HEAD `52792c0ec`. The dirty and staged set is as in `git status` (22 paths: 19 modified, 3 renamed). `Agents/stages/2471/*` was ignored.
- Node; vitest v4.1.12; jsdom per test file. Windows 11.
- 5.57.3 pristine and runtime: main checkout `C:\Projects\RisuAI\node_modules\svelte`, HEAD `b0050d0af`.

## Artifacts (scratch, outside the repository)

- `%TEMP%\d2471\g2\old-patched-{proxy,index}.js`, `patch-{old,new}-{proxy,index}.diff`, `dep.diff`
- `%TEMP%\d2471\g2\mutate.mjs`, `mut\{base,Mc,Mf,Mk,Ml,Mi,Mm,Mn}\{proxy,index}.js`, `runmut.ps1`, `mut-summary.txt`, `run-*.txt`
- `%TEMP%\d2471\g2\vitest.g2.config.mjs`, `vitest.g2probe.config.mjs`, `vitest.parity.config.mjs`, `parity\untouched.g2.svelte.test.ts`, `probe\hasLink.g2.svelte.test.ts`, `probe-{base,Ml}.txt`, `run-parity.txt`, `run-targeted.txt`, `check.txt`
- `%TEMP%\d2471\g2\cache-*` (vite caches)
- This report: `%TEMP%\d2471\gate2.md`
