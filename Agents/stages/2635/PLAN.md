STATUS: PLAN READY

# #2635 plan: model-grid list cache while a saved key is temporarily unreadable

This plan was meant for `Agents/stages/2635/PLAN.md` in the keycache worktree. The direct Write was denied by the ownership hook (role designer, worktree=none), so it is written here. The orchestrator or an owner should copy it into the worktree verbatim.

## Summary

- Defect: `ModelGridPicker` keys its shared list cache on `modelGridKeyDigest(currentKeyForUi(...))`. That value is `''` both for "no key" and for "wrapped key not decrypted yet".
- Consequence: the OpenRouter and NanoGPT-regular fetchers read the key through async `currentKey`, which waits for the unwrap. The list fetched WITH the real key is therefore stored under the NO-KEY id for up to 10 minutes, and is later swapped in as the no-key list without a fetch. Separately, while the key is unreadable, a no-key list that is already cached is shown and can be selected.
- Fix (one rule, one place): sources expose `keyUnavailable()`, which delegates to `slotKeyTemporarilyUnavailable`. While it is true, the picker neither reads nor fills the cache, starts no request, and shows the existing `vaultKeyTemporarilyUnavailableHint` in place of the grid. When the key becomes readable, it loads at once (no debounce).
- No new string, no persisted or format change, no locale edits.
- Tests: 4 reproducers (DESIGNED, NOT DEMONSTRATED), 4 compatibility/wiring guards and 7 mutants.

## Requirements and scope

- R1. The picker never stores a list fetched while a slot's key is temporarily unreadable, under any id. While that is the case, it never serves a cached list, including the no-key list. This is the maintainer ruling of 2026-12-22 in the brief: "no caching / clear as soon as the key is unreadable".
- R2. When the key changes from unavailable to readable, the list for the real key loads at once.
- R3. While the key is unavailable, the user sees why the list is missing (the existing hint). Manual mode keeps working.
- R4. Cache ids stay digest-only (MC-14477). No key material goes into ids, logs or the DOM. No write path changes, so MC-3074/MC-3076 are untouched.
- Out of scope:
  - `NanoGPTDashboard` and `NanoGPTProviderPicker` receive `currentKeyForUi` and fall back to an empty state on `''` (NanoGPTDashboard.svelte:19, NanoGPTProviderPicker.svelte:15-16). They have no cache and refetch reactively, so they are not affected.
  - The TTL and size limits of `modelGrid.ts`.

## Approach and stages

Single stage, single PR.

1. `src/ts/model/modelGrid.ts`, `ModelGridSource` type (lines 28-48): add a required member `keyUnavailable: () => boolean`.
   - Doc text: "True while the source's saved key is wrapped and not readable yet; the picker then neither reads nor fills the list cache. Read reactively."
   - It is required, so every future source has to decide it.
2. `src/ts/model/modelGridSources.ts` (lines 1-68): import `slotKeyTemporarilyUnavailable` from `../connections/slotEditor`. Add `keyUnavailable: () => slotKeyTemporarilyUnavailable(DBState.db, '<field>')` with `'openrouterKey'`, `'nanogptKey'` and `'ollamaApiKey'` respectively.
   - Why `slotEditor` and not a new `secretKey.ts` export: about a dozen BotSettings suites mock `secretKey` with factory-only exports. A new export there would throw "no export defined" in any suite that renders the real sources.
   - `slotEditor` is already imported for real by `BotSettings.svelte:31`, and `'openrouterKey' | 'nanogptKey' | 'ollamaApiKey'` are `ConnectionSlot` values (connections.ts:56).
3. `src/lib/UI/ModelGridPicker.svelte` (effect at lines 29-72, markup at lines 100-122):
   - Add `let keyUnavailable = $derived(source.keyUnavailable())`.
   - In the effect, after the manual-mode return and BEFORE `cacheId` and `getCachedModelGridItems`, add: `if (keyUnavailable) { items = []; loading = false; loadError = ''; skipDebounce = true; return }`.
   - The comment states the invariant: nothing is read from or stored in the list cache until the key is readable; the vault's version bump reruns this effect, which then loads at once.
   - Markup: after `{#if manual}`, add `{:else if keyUnavailable}` showing `language.vaultKeyTemporarilyUnavailableHint`, styled as in KeyListInput (`text-textcolor2 text-xs`, KeyListInput.svelte:39). The existing `loadError` and grid branches follow.
   - Reactivity: `connectionKeyTemporarilyUnavailable` reads `vaultVersion` (`$state`, keyVaultStore.svelte.ts:71, 203-210), `unwrapEnvelope` bumps it on success (keyVaultStore.svelte.ts:244-246), and `slotConnection` reads `DBState.db.connections`. The effect therefore reruns on unwrap and on connection edits. The KeyListInput hint already relies on this (KeyListInput.vaultHint.svelte.test.ts:45-80).

Why a gate rather than a sentinel id: a sentinel (for example `'?'` while unavailable) separates the ids, but the fetch still runs. A second request then follows once the key is readable, and the sentinel entry holds whatever the async read returned. Not touching the cache at all covers everything the sentinel would, with fewer moving parts.

Why not a gate inside `fetchItems` (throwing `VaultKeyUnavailableError`):
- It shows red error text.
- It still swaps in a cached no-key list, because the id is still `''`.
- It recovers only through the 400 ms debounce.

All four fetch paths are gated uniformly:

| Fetch path | What happens today while the key is unavailable |
|---|---|
| OpenRouter, NanoGPT-regular | The defect: both await `currentKey` (openrouter.ts:57, nanogpt.ts:167) |
| NanoGPT subscription | Requests with `''`, returns `[]` (nanogpt.ts:140) |
| Ollama | Fetches the unauthenticated cloud list (ollama.ts:29) and shows it as if no key existed |

## Expected files

| File | Change |
|---|---|
| src/ts/model/modelGrid.ts | `ModelGridSource.keyUnavailable` member and doc |
| src/ts/model/modelGridSources.ts | import; three `keyUnavailable` members |
| src/lib/UI/ModelGridPicker.svelte | derived gate, effect early return, hint branch |
| src/lib/UI/ModelGridPicker.svelte.test.ts | mock source gets `keyUnavailable` and an availability-aware `cacheKey`; T3, T4 |
| src/lib/UI/ModelGridPicker.vaultKey.svelte.test.ts (new) | T1, T2, T5, T6 over the real vault store |
| src/ts/model/tests/modelGridSources.test.ts | `slotEditor` mock; T7 |

There are no `en.ts` or locale edits. The hint key exists in en (en.ts:5715) and in all 7 non-English locales (cn, de, es, ja, ko, vi, zh-Hant; grep checked), so there is no ui-copy work.

## Invariants and compatibility

- I1. A cache entry is created only when the key state the id came from equals the key the fetcher reads.
  - While the key is readable, `currentKeyForUi` and async `currentKey` return the same pending, plain or readable value (keyVaultStore.svelte.ts:166-177 vs 279-299).
  - While it is unavailable, no entry is created.
- I2. Ids remain `${sourceId}:${digest}` and carry no key text (MC-14477). Unchanged.
- I3. Behaviour is byte-for-byte as today wherever `connectionKeyTemporarilyUnavailable === false` (keyVaultStore.svelte.ts:205, 209): platforms `none` and `relay`, plain keys, no connection, and needs-reentry envelopes. Upstream data, `.bin` and `.rtb` are untouched and there is no format change, so MC-175, MC-223 and MC-350 are not engaged.
- I4. Manual mode is unaffected: its effect branch returns before the gate, and its markup branch comes first.

## Acceptance scenarios

- A1. Android vault, wrapped OpenRouter key not yet decrypted: opening the picker starts no list request and shows the hint, not a grid.
- A2. Once the unwrap succeeds, the key's list loads at once and is shown.
- A3. A list fetched with a key is never later served as the no-key list. After the connection is removed, the no-key list is fetched.
- A4. A no-key list cached earlier is not shown while a key is unreadable.
- A5. Web/desktop, plain key, no key, and re-entry-needed envelopes: behaviour as before (immediate load, no hint).
- A6. Each source gates on its own key field.

## Required tests

Integration fixture for T1, T2, T5 and T6, built like the real producer (MC-329) and mirroring KeyListInput.vaultHint.svelte.test.ts:
- Connection: a `$state` connection `{ id, name, provider: 'openrouter', key: '', keyWrapped: 'ENVELOPE-n' }`. This is the shape the wrap pump leaves (provider per connections.ts:61).
- Vault: `installVaultHost({ platform: 'vault', ... })`. `src/ts/android/keyVault` is mocked with a held `unwrapKey` promise that the test releases, carrying the synthetic plain `SYNTH-OR-n`.
- Real modules: the picker, `modelGridSources`, `secretKey`, `slotEditor`, `keyVaultStore` and `modelGrid`.
- Mocked modules:
  - `stores.svelte`: a `$state` db holding `connections` and the openrouter fields.
  - `ModelGrid.svelte`: records its props.
  - `src/ts/model/openrouter`: its `getOpenRouterModels` awaits the real `currentKey('openrouterKey', DBState.db)` exactly as the provider does, and returns `or/personal` for a non-empty key and `or/public` otherwise.
- Timers and state: fake timers with `advanceTimersByTimeAsync`, `resetVaultStoreForTest` before and after each test, and one plain key per test, because the list cache is module state.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | On origin/main 691c97519, with the unwrap held and after `advance(1000)`: `expect(getOpenRouterModels).not.toHaveBeenCalled()` fails (called 1 time under cache id `openrouter:`), and `expect(target.textContent).toContain(language.vaultKeyTemporarilyUnavailableHint)` fails (no hint) | integration, new file |
| T2 | A3 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Steps: mount while unavailable; release the unwrap; `advance(400)`, so the pre-fix debounced load also completes; set `db.connections = []`; `advance(400)`. Then `expect(lastGrid().items?.map(i => i.id)).toEqual(['or/public'])` fails pre-fix with `['or/personal']`: the mount-time request awaited the real key, was cached under the no-key id, and was swapped in without a fetch | integration, new file |
| T3 | A2 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Picker unit. The mock source's `cacheKey` is `${prefix}:` while `db.keyUnavailable` is set, else `${prefix}:${keyRef}`, mimicking `currentKeyForUi`. Mount while unavailable, flip to readable, `advance(0)`. `expect(lastGrid().loading).toBe(false)` fails pre-fix, because the new id is debounced by 400 ms. Also assert `toHaveBeenLastCalledWith('one')`. Do not use the call count as the pre-fix failure: pre-fix it is already 1 from the mount fetch | ModelGridPicker.svelte.test.ts |
| T4 | A4 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Picker unit. Mount readable with `keyRef ''`, which caches `${prefix}:`. Then set `keyRef 'two'` and `keyUnavailable true`. `expect(target.textContent).toContain(hint)` fails pre-fix: the cached no-key list is swapped in and no hint is rendered | ModelGridPicker.svelte.test.ts |
| T5 | A5 | compatibility guard (passes before and after) | No host installed (platform `none`), two cases: (a) plain `key: 'SYNTH-PLAIN'`; (b) `key: ''` plus `keyWrapped` (needs re-entry). Both load at once and show the grid with no hint | integration, new file |
| T6 | A5 | compatibility guard (passes before and after) | Vault host installed, no openrouter connection: the no-key list loads at once with no hint | integration, new file |
| T7 | A6 | wiring guard. Before the fix it errors only because the member is absent; that is NOT reproducer evidence | Mock `vi.mock('../../connections/slotEditor')` with `slotKeyTemporarilyUnavailable: (_db, slot) => state.unavailable.has(slot)`. A `test.each` over the three ids and fields asserts true only for each source's own field | modelGridSources.test.ts |
| T8 | A5 | compatibility guard (passes before and after) | The existing `BotSettings.modelGridPicker.svelte.test.ts` and the existing picker and sources suites run unchanged, apart from the new mock-source member | existing |

A reproducer counts only after it is shown red on origin/main 691c97519, with the application files reverted and the new tests kept.
- A failure caused by the missing `keyUnavailable` member does not count.
- T1, T2 and T4 drive the real sources or test-supplied sources whose fields are ignored before the fix, so their pre-fix failures are behavioural.
- For T3, the test source's extra `keyUnavailable` member is ignored before the fix, so its failure is the debounce.

Runs: targeted vitest on the four test files, plus `pnpm check`, which type-checks the new required member against every source.

## Mutants to kill

| id | mutation (breaks one rule) | must fail |
|---|---|---|
| M1 | The picker ignores `keyUnavailable` (gate removed) | T1, T2, T4 |
| M2 | The gate moves after the `getCachedModelGridItems` swap | T4 |
| M3 | The gate leaves `skipDebounce` unchanged (no `= true`) | T3 |
| M4 | NanoGPT's `keyUnavailable` reads `'openrouterKey'` | T7 |
| M5 | Sources use `connectionNeedsReentry` instead of `slotKeyTemporarilyUnavailable` | T5(b) (hint shown, no fetch) and T1 (no hint) |
| M6 | The gate treats an empty UI key as unavailable (`currentKeyForUi(...) === ''`) | T6 |
| M7 | The hint branch is removed from the markup (gate kept) | T1 hint assertion, T4 |

Run mutants on scratch copies outside the repository and restore after each.

## Risks and trade-offs

- If the watchdog stalls, a key can stay temporarily unavailable, and the picker then shows the hint indefinitely with no list. This is accepted: the hint means the same elsewhere (KeyListInput, ConnectionCard.svelte:35), and manual mode stays available.
- Effect ordering: the gate must be evaluated inside the effect before any cache call. The `$derived` read inside the effect does this, and M2 guards it.
- In-flight request for key A, then the slot switches to a new envelope that is not yet readable: the cleanup cancels the UI update, and the entry stays under digest(A), which is the correct id. No change is needed.
- Gate 2 route: nothing persisted, no format change and no write path. The changed contract is the in-memory cache identity (MC-14477 plus R1). It is security-adjacent, because a key-fetched list can be served as the no-key list.
  - Failure scenario: the Android vault is on and the OpenRouter or NanoGPT key is wrapped. Bot Settings opens before the unwrap. The picker computes id `openrouter:` and starts a fetch that awaits the unwrap and sends the real key. The account-specific list (for NanoGPT, the personalized endpoint) is stored as the no-key list for 10 minutes. Removing the key later shows that list without a fetch.
  - Classification is the orchestrator's. My view: a fresh ordinary reviewer is proportionate; opus-reviewer is only needed if it is classed as security enforcement.

## Rewrite alternative

Not required (no Gate 1 verdict yet; the brief does not ask for one).

## Finding dispositions

Not applicable (first plan).

## Premises

- P1. The cache id comes from `source.cacheKey()` (ModelGridPicker.svelte:35), which uses `modelGridKeyDigest(currentKeyForUi(...))`, and an empty key maps to `''` (modelGridSources.ts:16-18, 26, 38, 55). REOPENED.
- P2. `connectionKeyForUi` returns `''` for an unreadable envelope (keyVaultStore.svelte.ts:175-176). REOPENED.
- P3. The OpenRouter and NanoGPT-regular fetchers await async `currentKey`, which waits for the unwrap and returns the real key (openrouter.ts:57, nanogpt.ts:167, keyVaultStore.svelte.ts:279-315). REOPENED.
- P4. Empty or failed results are evicted (modelGrid.ts:111-117); TTL is 10 min and the limit is 8 (modelGrid.ts:66-67). REOPENED.
- P5. `slotKeyTemporarilyUnavailable` is reactive and returns false off-vault, for plain keys and for re-entry envelopes (slotEditor.ts:23-26, keyVaultStore.svelte.ts:203-210). REOPENED.
- P6. The hint string exists in all 8 locales. REOPENED (grep).
- P7. The MC-3074, MC-3076 and MC-14477 wording and the maintainer ruling of 2026-12-22: INHERITED FROM BRIEF. There is no sizing packet, and the MC entries were not reopened, per the designer input rule.
- P8. The real-store fixture pattern works (KeyListInput.vaultHint.svelte.test.ts:1-80). REOPENED.
- P9. BotSettings suites mock `secretKey` with factory-only exports (for example BotSettings.modelGridPicker.svelte.test.ts:51-54), and that suite does not mock `slotEditor`. REOPENED.

## Open items

- O1. Presentation while the key is unavailable: the plan shows the existing hint in place of the grid; the alternative is a spinner until the key is readable. Recommended: the hint. It follows the app-wide precedent, needs no new copy, and stays truthful if the watchdog stalls. I treat it as settled by that precedent and the 2026-12-22 ruling, so it does not block. Ask the maintainer only if you judge it a new product choice.
- O2. Proposed record, if wanted: "The model picker neither fetches nor serves a cached list while the slot's saved key is temporarily unreadable, and shows the transient-key hint; it loads at once when the key becomes readable." Kind: product ruling (it implements the 2026-12-22 maintainer ruling).
- O3. No location survey is needed. Same-area follow-ups were checked: the NanoGPT dashboard and provider picker need no change. Nothing to fold in.
- O4. INCIDENT: the brief's target path `C:\Projects\RisuAI\.claude\worktrees\keycache\Agents\stages\2635\PLAN.md` was denied by the PreToolUse ownership hook (designer, worktree=none). The write was not retried. This file needs to be copied there by a writer that has a grant.

Artifacts: this file only (C:\Users\yor42\AppData\Local\Temp\keycache-2635-design\result.md). No repository writes.
