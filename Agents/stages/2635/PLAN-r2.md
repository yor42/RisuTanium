STATUS: PLAN READY

# #2635 plan, revision 2: model-grid list cache while a saved key is temporarily unreadable


## Summary

- Revision after the Gate 1 [REJECT] in g1-report.md (F1, F2 substantive; F3 editorial). Everything the review verified (reactivity, field consistency, T1, T2, T5, T6, M1 and M4 to M7) is kept.
- The defect is unchanged. The picker keys its list cache on `modelGridKeyDigest(currentKeyForUi(...))`, which is `''` both for no key and for a wrapped key that is not decrypted yet. OpenRouter and NanoGPT-regular fetch through async `currentKey`, which waits for the unwrap. So a list fetched with the real key gets stored under the no-key id.
- The fix is unchanged: a source member `keyUnavailable()`. While it is true, the picker neither reads nor fills the cache, starts no list request, and shows `vaultKeyTemporarilyUnavailableHint`. When it turns false, the list loads at once.
- New (F1): while the gate is up, each effect run starts a retry of the slot's key through a new source member `retryKey()`. It wraps `connectionKey` and never touches the list cache. A transient failure changes no reactive state, so the retry cannot loop (see the loop analysis).
- New (F2): T3 and T4 are redesigned so that M2 and M3 die. T9, T10 and T11 cover the retry. M8 to M11 are added.
- No new string, no persisted or format change, no locale edits.

## Requirements and scope

- R1. While a slot's key is temporarily unreadable, the picker stores no list fetched in that state under any id, and serves no cached list, the no-key list included. This is the maintainer ruling of 2026-12-22 in the original brief.
- R2. When the key changes from unavailable to readable, the real key's list loads at once.
- R3. While the key is unavailable, the hint is shown in place of the grid, and manual mode keeps working.
- R4 (new, F1). While the key is unavailable, the picker starts a retry of the key on every effect run. The retry never reads or writes the list cache and never surfaces an error. Mounting the picker, or switching manual back to list, is therefore a user-reachable way to try again, which is what the hint text promises (en.ts:5715).
- R5. Cache ids stay digest-only (MC-14477). No key material goes into ids, logs or the DOM. No write path changes, so MC-3074 and MC-3076 are untouched.
- Out of scope, unchanged: NanoGPTDashboard and NanoGPTProviderPicker (they have no cache), and the TTL and size limits of the cache.

## Approach and stages

Single stage, single PR.

1. `src/ts/model/modelGrid.ts`, `ModelGridSource`: add two required members.
   - `keyUnavailable: () => boolean`. Doc: true while the saved key is wrapped and not readable yet; the picker then neither reads nor fills the list cache; read reactively; never starts a vault call.
   - `retryKey: () => Promise<void>`. Doc: starts a read of the saved key, so a temporarily unreadable key is tried again; always resolves; never touches the list cache; call only from an effect, never from a `$derived` or a template.
2. `src/ts/connections/slotEditor.ts`: add `retrySlotKey(db, slot): Promise<void>`. It resolves `slotConnection(db, slot)`; with no connection it resolves at once. Otherwise it returns `connectionKey(conn).then(() => {}, () => {})`, with `connectionKey` from `./keyAccess`, which slotEditor already imports from.
   - The doc states the invariant: the result and any rejection are dropped. Readiness shows through `slotKeyTemporarilyUnavailable`, because the store bumps on success and on permanent failure.
3. `src/ts/model/modelGridSources.ts`: import `slotKeyTemporarilyUnavailable` and `retrySlotKey` from `../connections/slotEditor`. Each source gets `keyUnavailable: () => slotKeyTemporarilyUnavailable(DBState.db, F)` and `retryKey: () => retrySlotKey(DBState.db, F)`, with F = `'openrouterKey'`, `'nanogptKey'` and `'ollamaApiKey'` respectively. Why slotEditor and not secretKey (factory-only mocks of secretKey in the BotSettings suites) is as in r1.
4. `src/lib/UI/ModelGridPicker.svelte`:
   - Add `let keyUnavailable = $derived(source.keyUnavailable())`.
   - In the effect, after the manual return and before `cacheId` and `getCachedModelGridItems`: if `keyUnavailable`, set `items = []`, `loading = false`, `loadError = ''`, `skipDebounce = true`, then call `untrack(() => void source.retryKey())`, then return.
   - The comment states the invariant: nothing is read from or stored in the list cache until the key is readable. The retry's success bumps the vault version, which reruns this effect, and the list then loads at once.
   - Markup: add `{:else if keyUnavailable}` with the hint (`text-textcolor2 text-xs`) between the manual and `loadError` branches.

### Retry loop analysis (F1), traced in keyVaultStore.svelte.ts

- What the gated effect run depends on: `DBState.db[inputModeKey]`, `source` and `keyUnavailable`. The retry runs under `untrack`, and the synchronous part of `connectionKey` (279-293: `pendingFor`, `conn.key`, `wrappedOf`, `host`, `reentry.has`) writes no state, so the retry adds no dependency and makes no write during the run. `untrack` makes this structural rather than incidental.
- Which outcomes can rerun the effect: only a change of `keyUnavailable`, which reads `vaultVersion` (203-210).
  - `unwrapEnvelope` bumps only on success (244-246) and on a permanent failure (247-250).
  - A transient failure (`unavailable`, `timeout`, `other`) changes nothing (234-235, 242-256).
- The three outcomes:
  - Success: one bump. The gate turns false and the list loads at once. No further retry.
  - Permanent failure: one bump. `reentry` now holds the envelope, so the gate turns false and the picker behaves as for re-entry today (I3). No further retry.
  - Transient failure: no bump, so no rerun and no second retry from this run. `connectionKey` makes at most 2 unwrap attempts per call (295-313), and 1 when the watchdog has fired (310-312). It then rejects, and the rejection is swallowed in `retrySlotKey`.
- Concurrent effect runs share one native post through the `inflight` dedupe (238-241, 257). An unrelated envelope's bump recomputes the derived, but its value stays true, so the effect does not rerun. This is reasoned from Svelte's derived equality, not traced in Svelte source; it is not load-bearing, because a rerun would only add one bounded retry.
- `connectionKey` awaits `vaultReadyPromise` (294), so a retry during the boot window waits for boot, and then finds the boot result in `readable` or dedupes into the boot's in-flight unwrap.
- Result: each retry burst is caused by an external event (mount, manual-to-list switch, connection edit, slot switch), never by its own outcome. M11 below shows the analysis rests on "a transient failure does not bump".

The "gate rather than a sentinel id" and "not inside fetchItems" arguments are as in r1. The review accepted them ("Simpler path: none").

## Expected files

| File | Change |
|---|---|
| src/ts/model/modelGrid.ts | two `ModelGridSource` members and docs |
| src/ts/connections/slotEditor.ts | `retrySlotKey` |
| src/ts/model/modelGridSources.ts | imports; `keyUnavailable` and `retryKey` per source |
| src/lib/UI/ModelGridPicker.svelte | derived gate, effect early return with the untracked retry, hint branch |
| src/lib/UI/ModelGridPicker.svelte.test.ts | mock source gains `keyUnavailable` (from `db.keyUnavailable`), `retryKey` (`vi.fn`) and an availability-aware `cacheKey`; passthrough spies on `getCachedModelGridItems` and `hasModelGridCache` through an `importOriginal` mock of `src/ts/model/modelGrid`; T3, T4, T10 |
| src/lib/UI/ModelGridPicker.vaultKey.svelte.test.ts (new) | T1, T2, T5, T6, T9 |
| src/ts/model/tests/modelGridSources.test.ts | `slotEditor` mock with both functions; T7 |
| src/ts/connections/tests/slotEditor.retry.test.ts (new) | T11 over the real store and a mocked `src/ts/android/keyVault` |

No `en.ts` or locale edits; the hint key exists in all 8 locales (r1 P6).

## Invariants and compatibility

- I1 to I4 as in r1: the cache entry is consistent with the key the fetcher reads; ids are digest-only; behaviour is identical wherever `connectionKeyTemporarilyUnavailable` is false (platforms `none` and `android-legacy`, plain key, pending key, re-entry envelope, no connection); manual mode is unaffected.
- I5 (new). The retry runs only while the gate is up. It is never started from a `$derived` or a template, which preserves the store's rule that readers never start a vault call (keyVaultStore.svelte.ts:14-16). It never rejects to its caller.
- No `.bin`, `.rtb` or format change: MC-175, MC-223 and MC-350 are not engaged.

## Acceptance scenarios

- A1 to A6 as in r1: hint and no request while unavailable; the real list loads at once after the unwrap; a key-fetched list is never served as the no-key list; a cached no-key list is not read while unavailable; off-vault, plain, no-key and re-entry behave as before; each source gates on its own field.
- A7 (new). After a transient boot unwrap failure, opening the picker retries the key. When the retry succeeds, the list loads without any other action.
- A8 (new). A retry that keeps failing transiently leaves the hint up, makes a bounded number of unwrap calls and raises no error.

## Required tests

Integration fixture (T1, T2, T5, T6, T9) as in r1: a `$state` connection `{ id, name, provider: 'openrouter', key: '', keyWrapped }`, `installVaultHost({ platform: 'vault', ... })`, real picker, sources, secretKey, slotEditor, keyVaultStore and modelGrid. Mocks: `stores.svelte`, `ModelGrid.svelte`, an openrouter mock that awaits the real `currentKey`, and `src/ts/android/keyVault` with a per-test queue of `unwrapKey` results (held or immediate) and `watchdogFired: () => false`. Fake timers; `resetVaultStoreForTest` around each test.

- In T1 and T2, the held unwrap is started by the fetcher before the fix and by the retry after it, so `release` exists on both bases. r1 left this implicit; post-fix it holds only because of the retry.
- Pre-fix base for every reproducer: origin/main 691c97519, with the application files reverted and the tests kept. A failure caused by a missing member, import or export does not count.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Unchanged from r1. Mount with the unwrap held, then `advance(1000)`. `getOpenRouterModels` not called fails (called once under `openrouter:`), and the hint assertion fails | integration |
| T2 | A3 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Unchanged from r1. Final grid `['or/public']` fails with `['or/personal']` | integration |
| T3 | A2 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Redesigned (F2). Steps: mount readable with `keyRef 'one'` and `advance(0)`; the cache-miss path sets `skipDebounce = false`. Set `keyUnavailable = true` (cacheKey `${prefix}:`) and `flushSync`. In one step set `keyRef 'two'` and `keyUnavailable = false`, then `flushSync` and `advance(0)`. Assert `fetchItems` was last called with `'two'` and `lastGrid().loading === false`. Pre-fix, the `${prefix}:` miss arms a 400 ms timer and `${prefix}:two` is debounced 400 ms, so the last call is still `'one'` and loading is true | picker unit |
| T4 | A4 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Redesigned (F2). Mount readable with `keyRef ''`, `advance(0)`, which caches `${prefix}:`. `mockClear` both spies. Set `keyRef 'two'` and `keyUnavailable = true`, then `flushSync` and `advance(1000)`. Assert `getCachedModelGridItems` and `hasModelGridCache` are not called, `fetchItems` is called once in total, and the hint is shown. Pre-fix, `getCachedModelGridItems('${prefix}:')` is called and hits, which swaps the cached no-key list in, so the spy assertion fails. That is the cache-serve defect, not the missing markup | picker unit |
| T5 | A5 | compatibility guard (passes before and after) | As in r1: off-vault plain key, and a re-entry envelope; immediate load, no hint, and `unwrapKey` not called | integration |
| T6 | A5 | compatibility guard (passes before and after) | As in r1: vault host with no openrouter connection; immediate no-key load, no hint | integration |
| T7 | A6 | wiring guard. Before the fix it errors only because the members are absent; not reproducer evidence | The `slotEditor` mock records `slotKeyTemporarilyUnavailable` and `retrySlotKey`. `test.each` over the three sources asserts that each source's `keyUnavailable` and `retryKey` pass its own field | sources unit |
| T8 | A5 | compatibility guard (passes before and after) | The existing BotSettings, picker and sources suites run unchanged apart from the new mock-source members | existing |
| T9 | A7, A8 | compatibility guard for the retry (passes before and after: before the fix, the fetcher's `currentKey` is the retry) | (a) The boot's `unwrapKey` resolves `{ ok: false, code: 'timeout' }` through `unwrapAllForBoot()`. Mount; the second `unwrapKey` is held. Assert the hint is shown, then release it with `SYNTH-OR-9`, then `advance(0)`. Assert the grid is `['or/personal']`, `unwrapKey` was called 2 times and the hint is gone. (b) Every `unwrapKey` resolves `{ ok: false, code: 'unavailable' }` at once. Mount, `advance(5000)`. Assert the hint is shown, `unwrapKey` was called exactly 3 times (boot plus the retry's 2 attempts), `getOpenRouterModels` was not called, and there is no error text | integration |
| T10 | R4, I5 | wiring guard (new behaviour; before the fix the mock member is ignored, so it fails behaviourally, but it is not counted as a reproducer of #2635) | Mount with `keyUnavailable = true`: `retryKey` called once. Switch to manual: no further call. Switch back to list: one more call. Set `keyUnavailable = false`: no further call | picker unit |
| T11 | R4, I5 | new-function guard | Real store with the vault host and a mocked keyVault. (a) Both attempts transient: `await expect(retrySlotKey(db, 'openrouterKey')).resolves.toBeUndefined()`, `unwrapKey` called 2 times, and the slot is still temporarily unavailable. (b) Success: resolves, and `slotKeyTemporarilyUnavailable` turns false. (c) No connection, and (d) platform `none`: resolves, `unwrapKey` not called | slotEditor.retry.test.ts |

Notes on the T9(b) count:
- T9(b) asserts 3 calls. Pre-fix, the fetcher's `currentKey` likewise makes 2 attempts, so the count is 3 on both bases. Pre-fix T9(b) differs only in that `getOpenRouterModels` is called and error text shows, so before the fix T9(b) fails on those two assertions. Treat those two assertions as T1-equivalent reproducer evidence. The class stated for T9 applies to its retry and bound assertions.
- If the implementer prefers a clean before-and-after guard, split T9(b)'s count and hint into the guard and leave the rest to T1.

Runs: targeted vitest on the five test files plus `pnpm check`, which type-checks the two required members against every source.

## Mutants to kill

| id | mutation (breaks one rule) | must fail |
|---|---|---|
| M1 | The picker ignores `keyUnavailable` (gate removed) | T1, T2, T4 |
| M2 | The gate moves after the `getCachedModelGridItems` swap | T4 (spy called) |
| M3 | The gate does not set `skipDebounce = true` | T3 (`'two'` debounced 400 ms) |
| M4 | NanoGPT's `keyUnavailable` reads `'openrouterKey'` | T7 |
| M5 | Sources use `connectionNeedsReentry` instead of `slotKeyTemporarilyUnavailable` | T5(b), T1 |
| M6 | The gate treats an empty UI key as unavailable | T6 |
| M7 | The hint branch is removed (gate kept) | T1 hint assertion, T4 hint assertion |
| M8 | The picker's retry call is removed | T9(a) (the list never loads; `unwrapKey` called once), T10 |
| M9 | `retrySlotKey` drops the rejection handler | T11(a) (rejects with `VaultKeyUnavailableError`) |
| M10 | NanoGPT's `retryKey` passes `'openrouterKey'` | T7 |
| M11 | Premise mutant in keyVaultStore: `unwrapEnvelope` bumps on a transient failure | T9(b) (unbounded `unwrapKey` calls or a test timeout). This shows the loop analysis depends on that premise; it is not a new rule of this PR |

Run mutants on scratch copies outside the repository and restore after each.

## Risks and trade-offs

- A stalled watchdog, or a key that keeps failing transiently, leaves the hint up. Each mount or manual-to-list switch retries; there is no timer-driven retry, by design (bounded traffic, no loop). This is accepted and matches the hint's meaning elsewhere (KeyListInput, ConnectionCard).
- The retry adds native vault traffic only while the key is unavailable and the picker is shown: at most 2 posts per effect run, and posts are shared while in flight.
- Three suites mock `keyAccess` factory-only (binTranslateReader.test.ts, stdioApprovalList.svelte.test.ts, workspaceStdio.svelte.test.ts). `retrySlotKey` touches `connectionKey` only when called, and none of them render the picker. CI's full run confirms this.
- Gate 2 route: in-memory cache identity only; no persisted format and no write path. The reviewer and I agree that a fresh ordinary reviewer is proportionate. The orchestrator classifies.

## Rewrite alternative

Not required (the Gate 1 "Simpler path" found none).

## Finding dispositions

| finding | disposition |
|---|---|
| F1 (the gate removes the only retry; the hint becomes a dead end) | ADDRESSED. `retryKey` / `retrySlotKey`, called under `untrack` in the gated effect branch (R4, I5); loop analysis with store citations; T9 (transient, then success; and persistent transient, bounded), T10 and T11; mutants M8, M9, M11 |
| F2 (M2 and M3 survive; T4's red comes from the markup) | ADDRESSED. T3 now mounts readable, goes unavailable, then readable with a new id, and asserts a 0 ms load; its pre-fix failure is re-stated. T4 asserts through passthrough spies that `getCachedModelGridItems` and `hasModelGridCache` are not called while unavailable, so its pre-fix red is the cache serve. M2 is killed by T4, M3 by T3 |
| F3 (editorial: plan copy pending; T7 label) | ADDRESSED in part. The T7 label is kept. The worktree copy is still pending: the granted path `Agents/stages/2635/PLAN-r2.md` was denied by the hook (see O4) |
| Maintainer question (is a persistent hint acceptable if F1 is not wanted) | Moot under F1's fix: the retry makes "try again" truthful. No question raised |

## Premises

- P1 to P9 as in r1. P1 to P6, P8 and P9 were REOPENED in r1; the review re-verified P1 to P5. P7 (MC wording and the 2026-12-22 ruling) is INHERITED FROM BRIEF.
- P10. A transient unwrap failure changes no state and does not bump; success and permanent failure bump (keyVaultStore.svelte.ts:233-259). REOPENED.
- P11. `connectionKey` awaits `vaultReadyPromise`, makes at most 2 attempts (1 after the watchdog fired) and then throws `VaultKeyUnavailableError` (keyVaultStore.svelte.ts:279-315). The keyAccess wrapper only delegates (keyAccess.ts:23-25). REOPENED.
- P12. `inflight` dedupes concurrent unwraps of one envelope, and boot uses the same `unwrapEnvelope` (keyVaultStore.svelte.ts:237-258, 499-516). REOPENED.
- P13. The boot breaker gates wraps only, not `connectionKey` (keyVaultStore.svelte.ts:542, 767). REOPENED.
- P14. No suite mocks `slotEditor`; three suites mock `keyAccess` factory-only. REOPENED (grep over the worktree's `src`).
- P15. `VaultErrorCode` is `invalidated`, `unreadable`, `unavailable`, `timeout` or `other`; the permanent codes are `invalidated` and `unreadable` (keyVault.ts:18, keyVaultStore.svelte.ts:266-268). REOPENED.
- P16. A derived whose value is unchanged does not rerun its dependent effect. This is Svelte behaviour, reasoned and not traced in Svelte source; it is not load-bearing.

## Open items

- O1, O2 and O3 as in r1. O2's proposed record gains the retry: "...and retries the key while it shows the hint." Kind: product ruling.

Artifacts: this file only (C:\Users\yor42\AppData\Local\Temp\keycache\plan-r2.md). No repository writes.
