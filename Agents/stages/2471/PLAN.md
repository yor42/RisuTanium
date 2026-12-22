STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2471 plan: re-port the Svelte state-link patch onto svelte 5.61.1

Intended path: `C:\Projects\RisuAI\.claude\worktrees\svelte\Agents\stages\2471\PLAN.md`. The write-guard hook denied the designer's Write there (role=designer, worktree=none). This copy is in scratch. The Orchestrator (or an owner with a grant) copies it into the worktree verbatim.

## Summary

- The patch (DIRTY-RC, MC-1391) adds about 140 lines to the 5.57.3 `proxy.js` and one export line to `index.js`. A scratch `git merge-file` onto 5.61.1 auto-merges every hunk except three in `proxy.js` and the export tail of `index.js`. The resolutions are given below.
- In 5.61.1 a state source's real value (`s.v`) changes only inside the proxy trap (through `capture` → `apply`) or at a `fork()` commit. The patch's `s.v`-based write test therefore stays correct, and no new code path needs a hook. Over-reports are possible in async batch cases; they cost a save, never data. The app calls no `fork()`.
- `initial_source` (new in 5.61) proxies the old value of an untouched key. The plan keeps 5.57.3 record semantics: that proxy gets no record and no link.
- Rename `patches/svelte-5.57.3` to `patches/svelte-5.61.1`; pin version `5.61.1` and the hashes below; update 10 tracked app/config/test files and 4 `Agents/Tools` files.
- There is no honest regression reproducer: the pre-fix base fails only at plugin load. The tests are compatibility guards, plus mutants and a diagnostic that re-derives the stock literals. One stock literal is predicted to change.
- Open questions: pin `svelte` exactly and add it to the dependabot ignore list (recommended); edit `Agents/Tools`; device rows.
- Critical contract (dirty-tracking dependency): `opus-reviewer` for Gate 1 and Gate 2. It is not expensive to reverse, so no `senior-advisor`.

## Requirements and scope

- Ticket #2471 (upstream T2, d416a3cf7): `svelte` 5.61.x. `package.json` and `pnpm-lock.yaml` are already bumped in the worktree; installed is 5.61.1, lock integrity `sha512-2YU/U7NO…`.
- Required: the build, dev server and vitest serve a patched 5.61.1 runtime that has the same state-link API and the same hook semantics (MC-1391). The plugin keeps failing closed on any other version or bytes.
- Out of scope: any change to `dbWriteHook.ts` logic, to record semantics or to the save format; svelte `fork()` support; `docs/design/**` specs (see Expected files).

## Approach and stages

One stage, one coder. Every edit is a mechanical port plus pin updates.

### (1) What the patch changes relative to 5.57.3

Verified: pristine originals hash to the pinned `ce6032b1…` and `5b16e981…`. Scratch diffs are `%TEMP%\d2471\patch-*.diff`.

- P0: a two-line licence/derivation header in both files.
- P1, module scope: `set_state_write_hook(fn, on_error, on_link)`, `PATCH_ID`, `state_records` (WeakMap), `STATE_REF = Symbol(PATCH_ID)`, `record_of`, `adopt_record` (Axiom S: only array replacing array), `link_state_child` (dedupe; link callback only for `key === null`), and `call_write_hook` / `call_link_hook` (try/catch to the error sink).
- P2: inside `proxy()`, `var self`, `link_key` (array → `null`), and `return (self = new Proxy(…))`.
- P3, `defineProperty`: after the store, hook kind 2 with `(descriptor.value, descriptor.value)`, then the link.
- P4, `deleteProperty`: `existed` is computed from the pre-delete state, right after `sources.get`. Hook kind 1 only if it existed.
- P5, `get`: `STATE_REF` returns `self`. Link sites in the `get` and `has` source creation.
- P6, `set`:
  - `changed`/`stored`, untouched branch: `changed = !has || !Object.is(target[prop], value)`.
  - Existing-source branch: `adopt_record` when an object key's old value is a state proxy, then `changed = !Object.is(s.v, p)`.
  - After all signal updates: hook kind 0 if changed, then link `stored`. The hook therefore sees the pre-write links.
- P7, `index.js`: exports the API.

Invariants the patch provides:

- I1, Axiom L: every proxy stored into a proxy source is linked.
- I2: Axiom S.
- I3: one hook call per real-value-changing trap write, after the write and before the new link.
- I4: a hook or link-callback throw never fails a write.
- I5: with no callback registered, links are still recorded and reactivity is stock.

### (2) Re-port onto 5.61.1

3-way merge: ours = patched 5.57.3, base = pristine 5.57.3, theirs = pristine 5.61.1. P0, P1, P3, P4, P5 and P6's hook/link tail auto-merge. The auto-merged P3/P4 output was checked: the hook sits after `check_mutation` and the store, and `existed` sits before the `initial_source` reassignment. The conflicts resolve as follows:

- C1 (P2 vs new `initial_source`): keep upstream's `initial_source` arrow, then the patch's `var self; var link_key …; return (self = new Proxy(…`.
- C2 (P6, untouched branch): `if (!has || descriptor?.writable) { changed = !has || !Object.is(target[prop], value); s = initial_source(prop, descriptor); stored = proxy(value); unchecked_set(s, stored); sources.set(prop, s); }`.
  - `changed` compares the raw old value, as in 5.57.3. Do not compare against `s.v`: after `initial_source`, `s.v` holds a fresh proxy of the old value.
- C3 (P6, existing-source branch): `has = batch_value(s) !== UNINITIALIZED;` (upstream), then `var p = …`, then the patch's `adopt_record` line (unchanged, on `s.v`), `changed = !Object.is(s.v, p); stored = p; unchecked_set(s, p);`.
- `index.js`: keep both export tails. Upstream's `push_renderer`/`cross` lines come first, then the RISU PATCH line.
- Headers: `svelte@5.61.1`, copyright `2016-2026` (5.61.1 `LICENSE.md`).
- `PATCH_ID = 'risu-proxy-patch svelte@5.61.1 r1'`. The version is in the id, so the revision restarts.

Upstream interactions, and whether the record must observe them:

- `check_mutation(version)` now runs first in `defineProperty`, `deleteProperty` and `set` (5.61.1 `sources.js:154-166`). A throwing write changes nothing and calls no hook, because the hook comes after the throw point. No patch change.
- `unchecked_set`/`unchecked_increment` → `internal_set` → `Batch.capture` (5.61.1 `batch.js:1155-1236`). `source.v` is written only by `apply()`, and only when the batch is not a fork, the value is not `same`, and no later batch wrote the source (`:1220-1222`).
  - The only other `apply` caller is the fork commit (`:2311-2320`). `Batch#commit` rebases views without writing `source.v` (`:1307-1322`). The grep for `.v =` in `reactivity/` finds only `batch.js:2096` (`apply`) and `store.js`.
  - Consequences:
    - (a) The `same`-but-view-differs capture changes no real value. `changed` is false, which is correct.
    - (b) A later-batch case: the hook fires but the real value stays the later write's, which already reported. That is an over-report plus an extra never-removed link, so over-mark only.
    - (c) Fork writes report at write time, and the commit applies without a trap. This is unchanged from 5.57.3, where `capture` skipped `source.v` for forks (`batch.js:614-628`) and fork commit existed.
  - Keep `s.v`, not `batch_value(s)`, in `changed`, `existed` and `adopt_record`: persistence reads the real world.
- `initial_source` (`proxy.js:152-168`) creates a proxy of the old value on the first write, delete or truncation of an untouched key.
  - In the real world that proxy is overwritten in the same trap. It is visible only to teardowns, other batch views and discarded forks.
  - Writes into it reach a detached object that saves never read. Not recording it keeps 5.57.3 records exactly.
  - Residual: after a discarded `fork()` it can become the real value, and it is unrecorded (`dbWriteHook` `onWrite` returns when `rec === undefined`).
  - The app has no `fork()`. A grep finds it only in comments, in `RecentStrip.svelte`, `ToastHost.svelte` and `SettingsShellPage.svelte`.
- `batch_values`/`observed_value`/teardown (`reverted_values`, `teardown_version`): these are read paths in `ownKeys`, `has` and `set` bookkeeping and touch no patch line. The `length` truncation loop now uses `initial_source`, and it reports only the `length` write, as before.
- Not touched by the patch: `inspectable_array` (try/finally, DEV only) and the removed `aborted` and new renderer exports.
- `shared/clone.js` is byte-identical between the versions, so the `deepRead` trap-order claim in `dbChangeEffects` holds.

### (3) Rename, pins and references

Move `patches/svelte-5.57.3/` → `patches/svelte-5.61.1/`, then write the merged files with LF only (the 5.61.1 originals have 0 CR bytes). In `plugin.mjs`:

- `PINNED_VERSION = '5.61.1'`
- `ORIGINAL_SHA256.proxy = '987e06705a8a2bbc515bd1620fe6366daac2f8f747086f25aa8c09a91628776a'`
- `ORIGINAL_SHA256.index = '3530eb47f04ac4847e96dbf9a66255eeda01c152d37d841c094d7b5e7cfe4bc8'`

These are SHA-256 hashes of the worktree's installed `node_modules/.pnpm/svelte@5.61.1_…/src/internal/client/{proxy,index}.js`. The LH1 test re-proves them against the installed bytes.

### (6) Exact pin

The plugin guard throws at load for any installed version other than `PINNED_VERSION`, or other bytes, in the build, vitest and the dev server, so drift fails closed and never silently. Every install uses `--frozen-lockfile` (`ci.yml`, the release and Android workflows, `Dockerfile`). Drift therefore comes only from a local `pnpm update`/`add` or a dependabot PR: its monthly `minor-and-patch` group includes `svelte`, and the whole grouped PR would go red. Recommendation: see O1.

## Expected files

Found with `git grep` excluding `node_modules`, `pnpm-lock.yaml` and `Agents/`; `Agents/Tools` was surveyed separately. COMPLETE for tracked files.

- `patches/svelte-5.61.1/{proxy.js,index.js,plugin.mjs}` (renamed and rewritten).
- `vite.config.ts`: the import, and the `optimizeDeps` comment.
- `vitest.config.ts`: the import.
- `.gitattributes`: `patches/svelte-5.61.1/** text eol=lf`. MC-1548's intent carries over; note it in the PR.
- Comments only:
  - `src/ts/storage/svelteStatePatch.ts` (header);
  - `src/ts/storage/svelteStatePatch.d.ts` (first line);
  - `src/ts/storage/dbWriteHook.ts` (model comment);
  - `src/ts/storage/dbChangeEffects.svelte.ts` (the clone.js note becomes 5.61.1).
  - Optional: one known-limit sentence in `dbWriteHook.ts`: "a svelte `fork()` commit applies values without the proxy traps, so it is not reported; the app calls no `fork()`".
- Tests:
  - `src/ts/storage/tests/svelteProxyPatchPlugin.test.ts`: the path; `'5.61.1'` in the ok/query/hash trees; the mismatch tree becomes another version, e.g. `'5.61.2'`, and the regex becomes `made for 5\.61\.1`.
  - `svelteStatePatch.svelte.test.ts`: the header, and `'risu-proxy-patch svelte@5.61.1 r1'`.
  - `dbWriteHook.svelte.test.ts`: the header, the LITERALS comment and literals (T6), and the DELDERIVED test title if T6 shows that stock now throws.
  - New tests T3-T5 in `svelteStatePatch.svelte.test.ts`.
- `package.json` and `pnpm-lock.yaml` (specifier only, run `pnpm install`) and `.github/dependabot.yml` (ignore entry), both only if O1 is accepted.
- `Agents/Tools` (live tools, not records; O2):
  - `apply-cost/vite.config.mjs` and `ltm-eval/s4/vitest.s4.config.ts`: plugin path. They break after the rename.
  - `device/apk-provenance.ps1`: default `-Marker` becomes `risu-proxy-patch svelte@5.61.1`.
  - `save-gen/dirty-hook-cost.bench.mjs`: path, `PATCH_MARKER` and the stock-version comments.
- No change:
  - `Dockerfile` (`COPY patches ./patches`) and `.dockerignore` (does not name `patches`); `util/viteConfigDockerContext.test.ts` guards this.
  - `.github/workflows/docker-check.yml` (`patches/**` filter).
  - `docs/design/studio/{MODULE_LIST_SPEC_AMENDMENT_3_4,PRESET_ADVANCED_SPEC,PRESET_SEPARATE_PARAMS_SPEC,S6_REGEX_SPEC}.md`: dated specs that cite the version they traced. Editing them would falsify their evidence. The MODULE_LIST teardown cause changed mechanism in 5.61 (`reverted_values` gated by `teardown_version`), but its fix (no Studio writes from a teardown) is stricter and stays valid.
  - Historical `Agents/**` records.

## Invariants and compatibility

- I1-I5 hold unchanged; the hook signature is unchanged; `dbWriteHook.ts` logic is untouched.
- Fail-closed plugin: a version or hash mismatch throws at load in the build, tests and the dev server.
- No persisted-format change: `.bin`/`.rtb` round trips are unaffected (MC-175, MC-223, MC-774). No migration is needed (MC-350): records are in memory only.
- Upstream: `package.json` differs from upstream's `^5.61.0` only if O1 is accepted. Record this in the port notes for the `-s ours` merge (MC-2341, MC-4470).
- Accepted limitations carried over: the `dbWriteHook` known limits (raw containers, `defineProperty` raw values, `getOwnPropertyDescriptor` reads). Fork commit is unreported (pre-existing).

## Acceptance scenarios

- A1: the build, dev server and vitest serve the patched 5.61.1 runtime. Any other version or bytes throw.
- A2: every trap write that changes a real value is reported once, with kind/owner/prop/value/stored, after the write. Unchanged writes and no-op deletes report nothing.
- A3: writes to untouched keys, which take the 5.61 `initial_source` path (object key, array index, delete, `length` truncation), report and link exactly as on 5.57.3.
- A4: a write rejected by `check_mutation` (inside `$derived`) throws, reports nothing and leaves no new link.
- A5: records and links (I1, I2, the link-callback rule) and the error sink behave as before. Stock reactivity parity holds against raw `$state` and stock 5.61.1 literals.
- A6: the save and dirty suites stay green: they guard the end-to-end marks.
- A7: the production build contains `risu-proxy-patch svelte@5.61.1`, and the install self-check passes in a production runtime (MC-1337 H0).

## Required tests

None is a regression reproducer: on the pre-fix base (bumped lock, 5.57.3 patch) every suite fails at plugin load, and a setup failure does not qualify. Everything below is DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected result | fixture |
|---|---|---|---|---|
| T1 LH1 (updated) | A1 | compatibility guard | Passes on main (5.57.3 values) and after. It loads on the pre-fix base, but the new pinned version and hashes do not match the installed 5.57.3 bytes | fake trees from the installed originals (existing) |
| T2 PT0 (updated id) | A2, A5 | compatibility guard | passes before (old id) and after | compiled `$state` (existing) |
| T3 PT-UNTOUCHED (new) | A3 | compatibility guard. Also run it on main to show parity | Must pass on main (5.57.3) and after. Cases: (a) `state.box = {…}` never read → one `0:box`, and `stateRecords.get(state.box).k === 'box'`; (b) `list[0] = {…}` never read → one `0:0` and exactly one link callback; (c) `delete state.x` never read → one `1:x`; (d) `list.length = 0` with untouched elements → exactly one `0:length` | compiled `$state` in a `.svelte.test.ts` (jsdom), the shape the app's runes produce (MC-329) |
| T4 PT-UNSAFE (new) | A4 | compatibility guard (passes before and after) | `$derived.by` writes an existing key and a new key of a proxy created outside it: assert that it throws, that the hook gets no call and that there is no new link. Diagnostic note (reasoning only): on 5.57.3 a new-key write there may leave the key set, so do not assert key absence | compiled `$state` |
| T5 PT-REPLACE-ARRAY-UNTOUCHED (new) | A3, I2 | compatibility guard | An untouched array key replaced by a fresh array gets a fresh record (no adoption, as on 5.57.3); read-then-replace adopts (existing test) | compiled `$state` |
| T6 LITERALS (re-derived) | A5 | diagnostic first, then a guard | Run the five helpers with `hooked=false` under a scratch vitest config without `svelteProxyPatch` (stock 5.61.1), then pin the observed values. PREDICTED (reasoning only): `derived` changes from `'none'` to the `state_unsafe_mutation` message prefix, because `deleteProperty` now checks `version` first; the others are unchanged | existing helpers |
| T7 existing suites | A5, A6 | compatibility guards | `src/ts/storage/tests/` `dbWriteHook*`, `svelteStatePatch`, `svelteProxyPatchPlugin`, `globalApi.saveStore2.writeHook`, `presetSlotSync.writeHook`, `presetOverwriteHook`, `*Dirty`, `store2/staticsMemo.hook`; `util/viteConfigDockerContext.test.ts` | existing |
| T8 build and type checks | A1, A7 | compatibility guard | `pnpm check`; `pnpm build` (the plugin's real load path and the static named import); `apk-provenance.ps1 -Expect present` on `dist` | n/a |
| D1 PC production row | A7 | PC row (recommended gating) | Scratch prod server; CDP: `isDbWriteHookLive()` is true and no `dbWriteHook.selfCheck` caught error; edit a synthetic character, reload, and the edit persists | synthetic profile |
| D2 Note 9 H0 row | A7 | device row (O3) | branch APK: the hook is live, and an edit survives a restart | synthetic data (no ask, MC-1666) |

Full PR CI is the broad guard for 5.58-5.61 behaviour changes (teardown, async batches) across the app. The triage note "fixes effects stopping after an unrelated throw" has no reproducer here (O4).

## Mutants to kill

These are scratch only: a `%TEMP%` vitest config wraps the repository config and puts a `pre` load plugin ahead of `svelteProxyPatch` that serves the mutated `proxy.js`. No repository file is swapped (gates.md, "Break the rule before hand-back").

- M1: the untouched branch drops `changed = …` (stays false). Must fail: T3 (a)/(b), and PT0 `0:1=7`.
- M2: C2 compares `!Object.is(s.v, stored)` after `initial_source`. EQUIVALENT: a same-value object write would need the target's raw old object, which app code cannot reach. Record it with no test.
- M3: `existed` moved after `unchecked_set(s, UNINITIALIZED)`. Must fail: PT0 `1:n=undefined` and T3 (c).
- M4: `adopt_record` call removed in C3. Must fail: the existing "records are shared only between arrays".
- M5: C3 links `stored` before `call_write_hook`. Must fail: a `dbWriteHook.svelte.test.ts` move or list-rule test; the implementer names which. If none fails, add one: a tagged character moved between list slots produces no `placed` mark.
- M6: hook call moved above `check_mutation` in `set`. Must fail: T4.
- M7a: `PINNED_VERSION` check removed. Must fail: LH1 "throws for another installed Svelte version".
- M7b: a wrong proxy hash. Must fail: LH1 "serves the patched … exact originals".
- M8: C2 links `initial_source`'s old proxy (`link_state_child(s.v, self, link_key(prop))`). Must fail: T3 (b) (the link callback fires twice) and T5.

## Risks and trade-offs

- R1, silent under-report if a conflict is resolved wrongly: covered by M1, M3, M6 and T3.
- R2, async-batch over-reports: costs a save, never data.
- R3, `fork()` adopted later: unreported commits, and unrecorded values after a discarded fork. Mitigated by the comment-level known limit. Proposed record: `Kind: scope cut`; the follow-up is filed only if `fork()` is adopted.
- R4, production paths (`DEV=false`) are not unit-tested: covered by T8, D1 and D2.
- R5, app-wide 5.61 semantics (teardown values, renderer API, removed `aborted`): only compiled code imports `svelte/internal/client` apart from the seam. Full CI covers this.
- R6, dependabot grouped PRs go red on every `svelte` bump (O1).
- Trade-off: not recording `initial_source` proxies keeps 5.57.3 semantics exactly, at the cost of the fork-only residual in R3.

## Premises

- REOPENED:
  - the pinned 5.57.3 hashes (match);
  - the patch diff and the 5.57.3 → 5.61.1 upstream diffs;
  - the scratch 3-way merge (3 conflicts in `proxy.js`, 1 in `index.js`);
  - `capture`/`apply`/fork commit/`Batch#commit`, and `check_mutation`/`unchecked_set`/`internal_set`;
  - `initial_source`;
  - no `fork()` in `src`;
  - `onWrite`'s unrecorded-owner return;
  - `clone.js` identical, and `svelte/internal/client` export map unchanged;
  - the reference survey;
  - frozen-lockfile installs, and the dependabot groups;
  - ticket text via `gh issue view 2471`;
  - MC-1391, MC-1337 and MC-1548 entries.
- INHERITED FROM BRIEF: the worktree `node_modules` is a real 5.61.1 install (consistent with its `package.json` and the `.pnpm` target).
- The T6 literal change is PREDICTED by reasoning, not executed.

## Open items

- O1, `Kind: product ruling` (repo dependency policy): pin `"svelte": "5.61.1"` exactly, and add `svelte` to the dependabot `ignore` list ("update by hand: each bump re-ports patches/svelte-*").
  - Recommended: yes to both. The plugin already fails closed, so this avoids surprise red PRs; it is not about safety.
  - It deviates from the ticket's `^5.61.0`, so ask the maintainer.
  - Alternative: keep the caret and rely on the lock (MC-1391 "the lockfile pins").
- O2: may this PR edit the four `Agents/Tools` files? Two of them break on the rename. A write grant may be needed under ownership.md. Recommended: yes, in this PR.
- O3: device rows. Recommended: D1 gating. D2 gating too, because the MVP holds live data (MC-350) and MC-1337 makes a live hook a release blocker.
- O4: the triage note "fixes effects stopping after an unrelated throw" is unverified. 5.61.1 ships no CHANGELOG. A reproducer needs the upstream changelog entry or PR; an investigator can find it if the maintainer wants that fix proven.
- O5 (optional, small): add `patches/svelte-5.61.1/README.md`, the "checklist on every Svelte upgrade" of MC-1391, which does not exist in the repo yet. Its steps: the 3-way merge, conflict rules C1-C3, hashes, the reference list, T3-T6 and M1-M8.
- O6: copy this file to the intended worktree path (the designer's write was denied).

Artifacts (scratch, outside the repo): `%TEMP%\d2471\{patch-proxy,patch-index,up-proxy,up-index}.diff`, `%TEMP%\d2471\merge\{ours,base,theirs,merged}-{proxy,index}.js`, and this file.
