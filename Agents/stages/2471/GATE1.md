[EDITORIAL]

# Gate 1 review: #2471 re-port of the Svelte state-link patch onto svelte 5.61.1

Reviewer: opus-reviewer (fresh, independent; dispatch 2471-g1). Read-only in the repository; scratch only under `%TEMP%\d2471\g1\`.

## Summary

- Changed critical contract: dirty-tracking dependency (the patched proxy's write hook and parent links that `dbWriteHook.ts` relies on to mark saves). Failure scenario checked: a wrong re-port under-reports a real state write, so an edit is never saved.
- I found no SUBSTANTIVE defect. C1 to C3 and the `index.js` resolution are correct. I applied them to the designer's merge output in scratch and ran them under the worktree's vitest config. Every T3, T4 and T5 case passes. M1, M3 and M8 are killed by T3 probes, M4 by the existing adoption test and M5 by existing dbWriteHook tests. The equivalent mutant M2 survives, as the plan predicts. The storage and studio mark suites pass apart from the expected id, pin and literal updates.
- I verified the claim that `s.v` changes only through `apply` (trap capture or fork commit) against the 5.61.1 source. The only other real-value write is `initial_source`, and the plan already accounts for it. The new async-batch paths can over-report but never under-report.
- Skipping `initial_source` proxies from records is safe without `fork()`. The app calls no `fork()`. The plan understates the fork residual (E3).
- The reference list is COMPLETE.
- The four findings are all EDITORIAL: two mutant-kill claims are wrong (E1, E2), the fork residual is understated (E3) and the grep scope claim is imprecise (E4). None of them blocks.

## Findings

### E1 EDITORIAL: M8 is not killed by T5

The plan says M8 (C2 links the `initial_source` old proxy) "must fail T3 (b) and T5". When executed, M8 fails only T3(b), because the link callback fires twice: `["list","list"]`. A T5 written as the plan describes still passes under M8. The fresh array still gets its own record linked under `items`, and M8 adds no adoption. Correction: list T3(b) alone as M8's killer, or give T5 an assertion that the replaced (old) proxy has no record.

### E2 EDITORIAL: M5's fallback test points the wrong way

M5 moves the link above the hook. The plan's fallback is "a tagged character moved between list slots produces no `placed` mark". M5 cannot fail that assertion.

- The actual failure: link-before-hook runs `onLink` (`dbWriteHook.ts`, `onLink`), which tags a new character's record before `onWrite` runs. The list rule then sees it as already tagged and treats it as a move, so a NEW character gets no character mark.
- When executed, M5 fails these existing tests in `dbWriteHook.svelte.test.ts`:
  - F2 "T6: a character that is already a $state proxy, assigned into a list slot, is marked by id" (`newChar:cF`);
  - three U1 placement tests ("push, a splice at the end, …", "a push of two characters …", "a middle overwrite and an unshift …").
- Correction: name those tests as M5's killers. If a fallback is kept, it must be "a new (untagged) character placed in a list slot is marked", not the move case.

### E3 EDITORIAL: R3 understates the fork residual

The plan says the unrecorded `initial_source` proxy "can become the real value after a discarded `fork()`".

- Source (5.61.1 `proxy.js` `initial_source`, and `batch.js` `capture` with `!this.is_fork` gating `apply`): `initial_source` writes `s.v = proxy(old)` directly, which is the real value. Inside a fork, the following `unchecked_set` does not apply.
- So while a fork is merely pending, the real value of that key is already the unrecorded old proxy. A real-world write into it (`state.box.n = …`) reaches `onWrite` with `rec === undefined` and is not marked. This is not limited to the discard case.
- It is the same fork-only class, and it is unreachable today: there is no `fork` import or call in `src` (grep of `src/**` for an `import {… fork …} from 'svelte'` or a `fork(` call found only comments in `RecentStrip.svelte`, `ToastHost.svelte` and `SettingsShellPage.svelte`).
- Correction: state the pending-fork window in R3 and in the optional known-limit sentence ("a write made while a fork is pending, or after it is discarded, to a key the fork first wrote is not reported").

### E4 EDITORIAL: the grep's stated scope is narrower than the claim

The plan says the grep for `.v =` in `reactivity/` finds only `batch.js:2096` and `store.js`. Over all of `src/internal/client`, the same search also finds:

- `proxy.js:158` (`initial_source`, which the plan handles separately);
- `runtime.js:928` and `runtime.js:1216` (`derived.v`; deriveds are never proxy key sources).

The conclusion holds. Correction: widen the cited scope so the premise list is accurate.

## Checks requested by the brief

### C1 to C3 and `index.js` (executed and traced)

I resolved them in scratch exactly as the plan's text says (`%TEMP%\d2471\g1\resolve.mjs` → `g1\base\{proxy,index}.js`; 0 CR bytes):

- C1: upstream `initial_source`, then `var self; var link_key; return (self = new Proxy(`. Placement is correct: `initial_source` does not need `self`.
- C2:
  - `changed = !has || !Object.is(target[prop], value)` is taken before `initial_source` and stays correct after it. Svelte never writes the target, so `target[prop]` is the untouched key's real (raw) value.
  - Comparing against `s.v` (M2) can only over-report: a fresh proxy of the raw old object never equals `proxy(value)`. That case needs the raw old object, which app code cannot reach. I accept the plan's EQUIVALENT ruling (executed: M2 survives every probe).
  - `stored = proxy(value)` is evaluated after `initial_source`, as upstream does, and the same object is passed to `unchecked_set` and to the link.
- C3: `has = batch_value(s) …` (upstream), then `adopt_record` on `s.v`, then `changed = !Object.is(s.v, p)`, then `unchecked_set(s, p)`.
  - `internal_set` gives `same = (value === source.v)` (`sources.js` `internal_set`, `equals` unchanged; `equality.js` diff only removes `not_equal`). `apply` runs only when `!same`.
  - A real change therefore implies `!Object.is(s.v, p)`, except ±0: `same` is true, so there is no apply and the hook fires, which is an over-report.
  - A NaN-over-NaN write applies an identical value and does not report, which is correct.
- `deleteProperty`: `existed` is read before the `initial_source` branch (merged output, `existed` line ahead of `if (s === undefined && prop in target)`).
- `index.js`: the upstream renderer exports followed by the RISU PATCH line.
- Merge inputs are verified by hash: `base-proxy.js` = `ce6032b1…` (pristine 5.57.3), `theirs-proxy.js` = `987e0670…` (installed 5.61.1), and `ours-proxy.js` is byte-identical to `patches/svelte-5.57.3/proxy.js` (`c5ac3c9f…`). The installed 5.61.1 `proxy.js` and `index.js` hash to the plan's `987e0670…` and `3530eb47…`.

### Other 5.61.1 paths that write a source value or create proxies (traced)

- `.v` writes over all of `src/internal/client`:
  - `proxy.js:158` (`initial_source`);
  - `batch.js:2096` (`apply`);
  - `store.js:53,62` (store subscriptions, not proxy keys);
  - `runtime.js:928,1216` (deriveds).
- `apply` callers: `batch.js:1221` (`capture`, non-fork, `!same`, `later === null`) and `batch.js:2319` (fork commit) only.
- `#commit` (`batch.js:1307-1322`) rewrites only other batches' `current` maps. `discard()` (`:1279-1290`) runs callbacks, rejects async deriveds and unlinks; it writes no `source.v`.
- Earlier-batch write after a later batch wrote the source (`later !== null`, async mode is on in `vite.config.ts` and `vitest.config.ts`): no apply. The real value stays at the later batch's value, which was already reported. The hook fires on `!Object.is(s.v, p)`, so this is an over-report plus an extra link, never an under-report.
- `initial_source` in a non-fork trap: it is a brand-new source, so `later_writer` is null and `same` is false for any object. The following `unchecked_set` always applies in the same trap, so the old proxy never stays real outside a fork.
- Proxy creators: the `proxy()` callers are `sources.js` (`should_proxy`), `props.js` and `index.js`, the same set as 5.57.3. `defineProperty`'s `unchecked_set(s, descriptor.value, true)` proxies the value without a link. That is the accepted pre-existing limit ("`defineProperty` raw values").
- Array methods, including the DEV `inspectable_array` wrapper (now try/finally), and the `length` truncation loop: all writes go through the `set`/`deleteProperty` traps. Truncated elements report nothing beyond `0:length`, as on 5.57.3 (executed, T3(d)).
- `check_mutation(version)` is first in `defineProperty`, `deleteProperty` and `set`. A throw comes before `initial_source`, any store and the hook (executed, T4: three `state_unsafe_mutation` throws, no hook call, no record on the would-be stored proxy).
- Teardown view (diagnostic, executed): a teardown reading an untouched key replaced in the same flush saw the new, recorded proxy. I could not construct a teardown that observes the old proxy with a simple effect. This is diagnostic only; the plan's reasoning (the old proxy is detached from the real world outside forks) still holds from source.
- An eager-effect flush inside `capture` can throw after `apply` and before the hook. This is the same in 5.57.3 (`sources.js` `internal_set` → `flush_eager_effects`), so it is not a regression.

### Skipping `initial_source` proxies from records (traced)

This is safe without `fork()`. Outside forks, the old proxy is reachable only through other batches' views and teardown `reverted_values`. Writes into it reach a proxy whose sources no real-world value holds, which is the same detachment stock Svelte gives. If code stores it somewhere real, the storing trap links it (Axiom L), so it is recorded from then on. The fork case is E3.

### Reference and rename list (executed)

`git grep` over tracked files in the worktree, excluding `pnpm-lock.yaml`, `node_modules` and historical `Agents/**` records. Patterns: `5\.57\.3`, `svelte-5\.57`, `5\.57`, `risu-proxy-patch`, `patches/svelte`, `svelteProxyPatch`, `proxy-patch`.

- Raw `5.57` hits: 26 lines. Excluding unrelated numeric hits (`DESIGN_PHILOSOPHY.md` colour row, `discord-mark-white.svg`, `swipeGesture.test.ts`, `slashS5.composer` test title) leaves 22.
- Of those, the dated `docs/design/studio/*` specs (5 lines) and `docs/workflow/2026-11-03-workflow-cutover.md` (1) are correctly left alone.
- The remaining 16 lines fall in exactly the 13 tracked files the plan lists (3 patch files, `vite.config.ts`, `vitest.config.ts`, `.gitattributes`, 4 storage sources, 3 tests).
- `Agents/Tools`: exactly the plan's 4 files (`apply-cost/vite.config.mjs`, `ltm-eval/s4/vitest.s4.config.ts`, `device/apk-provenance.ps1`, `save-gen/dirty-hook-cost.bench.mjs`, the last including its lines 2 and 12 stock-version comments). The other `5.57` hits under `Agents/Tools` are numbers in `approve-eval` jsonl data.
- `.github/**`, `Dockerfile` and `scripts`: no hits.
- Status: COMPLETE.

### Test and mutant adequacy (executed where marked)

| Mutant | Plan's claimed killer | Executed result |
|---|---|---|
| M1 | T3(a)(b), PT0 `0:1=7` | killed: T3a, T3b, and my same-value/different-value probe |
| M2 | equivalent | survives every probe (as predicted) |
| M3 | PT0 `1:n=undefined`, T3(c) | killed: T3c (PT0 not run under M3) |
| M4 | "records are shared only between arrays" | killed: that test |
| M5 | "a move or list-rule test" | killed: F2 `newChar:cF` and 3 U1 tests. Plan's fallback is wrong (E2) |
| M8 | T3(b), T5 | killed by T3b only (E1) |
| M6, M7a, M7b | T4; LH1 | not executed (reasoning: M6 is artificial but killable; LH1 asserts version and hash) |

- T6 prediction, executed under the resolved patched runtime: LITERALS fails only on `derived`, which becomes `"state_unsafe_mutation\nUpdating state ins…"`; the other five values are unchanged. The DELDERIVED parity test (raw vs hooked) still passes. The plan's PREDICTED change is confirmed.
- Pre-fix parity: the plan's requirement to run T3 to T5 on main (5.57.3) too is appropriate. I did not run them on main.

## Simpler path (advisory, MC-777)

None found. The complexity comes from Svelte offering no supported write hook, so an in-place patch of `proxy.js` is the smallest mechanism. This port adds no new mechanism: it is three conflict hunks and pin updates. The planned O5 README checklist is the cheap way to keep later bumps mechanical.

## Maintainer questions

None new. O3 (device rows D1 and D2 as gating) and O4 (proving the upstream "effects stopping after an unrelated throw" fix) stay open in the plan for the session to ask; the brief settled only O1 and O2.

## Non-blocking improvements (advisory)

- Fork guard. A one-line guard (a test asserting that no `src` module imports `fork` from `svelte`, or a dev-time throw in the seam) would turn the E3 class from a comment into a failing check if `fork()` is ever adopted. Cost: one small test. Benefit: closes the only path where a real value goes unrecorded.
- Same-value probe. Add to T3: (e) a same-primitive write to an untouched key reports nothing, and a different one reports once. Under M1 this also fails, and it pins the `!has ||` short-circuit.
- Stock-literal derivation. T6's "scratch config without the plugin" may not load `dbWriteHook.svelte.test.ts`, because the seam's named imports are undefined on stock. The executed value above and the raw-vs-hooked DELDERIVED parity give equivalent evidence. The implementer may cite these instead of a stock run.

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\svelte`.

- HEAD `52792c0ec`.
- Dirty: `package.json` (svelte `^5.61.0`), `pnpm-lock.yaml`, untracked `Agents/stages/2471/`.
- Installed `node_modules/svelte` → `.pnpm/svelte@5.61.1_@typescript-eslint+types@8.58.0`, version 5.61.1.
- Pristine 5.57.3 in `C:\Projects\RisuAI\node_modules\svelte`.
- Node with vitest v4.1.12, jsdom per test file.

Commands, all from the worktree root:

- `node node_modules\vitest\vitest.mjs run --config %TEMP%\d2471\g1\vitest.g1.config.mjs` with `G1_DIR` selecting the variant. The scratch config imports the worktree's `vitest.config.ts`, drops `risu-svelte-proxy-patch`, puts a `pre` load plugin first that serves the scratch `proxy.js` and `index.js` (it asserts the `svelte@5.61.1` path), and sets `cacheDir` to scratch.
- Probes (`g1\probe\untouched.g1.svelte.test.ts`, 9 tests):
  - base: 9/9 pass;
  - M1: 3 fail; M3: 1 fail; M8: 1 fail;
  - M2, M4, M5: pass.
- Existing `svelteStatePatch.svelte.test.ts` and `dbWriteHook.svelte.test.ts` (68 tests):
  - base: 2 expected fails (PT0 id still `5.57.3`, LITERALS `derived`);
  - M4: plus the adoption test;
  - M5: plus F2 T6 and 3 U1 tests.
- Broader run of `src/ts/storage/tests`, `src/ts/studio/edit/tests` and `src/ts/storage/presetKeep/tests` on base (776 files, 19202 tests): 5 fail.
  - 4 are expected until the plan's edits land: LITERALS, 2 LH1 plugin tests on the pin, and the PT0 id.
  - 1 is `presetOpenrouter.svelte.test.ts` "a container that cannot be copied …", a 20 s timeout under full parallel load. That file alone passes 8/8 in 15 s, so I attribute it to load, not to the port (not re-run on 5.57.3).
- Repository untouched: `git status --short` was unchanged after the runs, and the worktree `node_modules/.vite/vitest` mtime (17:39) predates them.

Source citations (5.61.1, the worktree's installed copy):

- `proxy.js:152-168` (`initial_source`);
- `reactivity/sources.js:154-166` (`check_mutation`), `:191-199` (`unchecked_set`), `:223-238` (`internal_set`);
- `reactivity/batch.js:1155-1236` (`capture`), `:1279-1290` (`discard`), `:1307-1322` (`#commit`), `:2093-2104` (`apply`), `:2250-2337` (`fork`).

5.57.3 citation: `reactivity/batch.js:614-628` (`capture` set `source.v` unless fork).

## Artifacts (scratch, outside the repository)

- `%TEMP%\d2471\g1\resolve.mjs`: applies C1 to C3 and the index resolution, plus mutants M1, M2, M3, M4, M5 and M8.
- `%TEMP%\d2471\g1\{base,M1,M2,M3,M4,M5,M8}\{proxy,index}.js`
- `%TEMP%\d2471\g1\vitest.g1.config.mjs`, `run.ps1`, `probe\untouched.g1.svelte.test.ts`
- `%TEMP%\d2471\g1\run-*.txt` and `probe-log.txt` (outputs); `%TEMP%\d2471\g1\cache\` (vite cache)
- This report: `%TEMP%\d2471\gate1.md`
