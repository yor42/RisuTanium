[ACCEPT]

Scope: uncommitted diff in StudioPluginImportOffer.svelte and its test, checked against offer.ts (assetGodOffer), assetGod.ts (assetGodValue/readAssetGod), cmv5.ts (ownValue), coldRetained.ts (findChaIdHolders), assetSetters.ts (moduleSlotsWithId), moduleStub.ts.

## Equivalence: gate false implies offerState 'hidden' (reasoning, source read)
- Holders: gate filter uses `character?.chaId === chaId`, the same predicate as findChaIdHolders. For a real array (DBState.db.characters), counts are identical, so `!== 1` gives hidden in both.
- group / coldstorage: offer hides both. Offer additionally hides license 'private', so the gate is a superset (more permissive), which is safe.
- Modules: same moduleSlotsWithId and isModuleStub calls. Null or non-object slots are filtered out inside moduleSlotsWithId, so hasAssetGodKey(null) cannot throw.
- Key presence: assetGodValue is `ownValue(slot,spelling)` (own descriptor .value), then typeof object and non-null, then hasOwn(ext,'assetGod'). The gate is hasOwn(slot,spelling) then `slot[spelling]`, then the same check, over the same two spellings in the same "some" order. Cases:
  - Missing or inherited key: both false.
  - Non-object value: both false.
  - Own `__proto__` key from JSON.parse: an own data property shadows the accessor, so the read returns the own value. Both agree.
  - Own accessor property: ownValue returns undefined, and the gate may read an object. The gate is then true and the offer says 'absent' (hidden). The gate is only more permissive, so this is safe.
  - A value of undefined or null under assetGod: gate true, offer 'absent', hidden. Safe.
  So no owner exists where the gate is false and the offer would show.

## Test (executed)
- `node node_modules/vitest/vitest.mjs run src/lib/Studio src/ts/pluginImport`: 196 files, 4105 tests, all passed (log in scratch dir run.txt).
- Mutant: replaced `if (!mayHaveAssetGod(ref))` with `if (false)` in the real file, ran StudioPluginImportOffer.svelte.test.ts. The new test failed at `expect(offerState).not.toHaveBeenCalled()` (1 failed, 9 passed). The file was restored byte-for-byte; the hash matches the backup and `git diff --stat` still shows 29+15 insertions. The new test is a regression reproducer for the loading-the-core purpose. It covers a character and a module without the key. It does not cover group, cold, stub, duplicate or the `extensions` spelling, but those are source-equivalent as shown above.

## Findings
1. EDITORIAL, known-limitation: mayHaveAssetGod runs synchronously inside the $effect, so its reads of DBState.db.characters (length, each chaId, type, coldstorage) and the slot's extentions/extensions keys are now tracked. Previously offerState ran after an await and was untracked. The effect can now re-run, reset the offer to 'hidden' and re-ask when the character list changes (a cold restore, or an added or removed character). That is plausibly desirable. In-flight importNow uses `stale()`, which depends on `token`. The only writers I found under src/ts/studio/edit create `extentions` only when absent, and the gate would already have been false then, so I found no mid-import abort. If untracked behaviour is wanted, wrap the gate call in `untrack`. Not blocking.
2. EDITORIAL: the gate throws if `DBState.db.characters` is not an array, whereas findChaIdHolders guards that. The throw is inside an async function, so it becomes an unhandled rejection with the offer staying hidden. It is unreachable in normal state.

Simpler path: none found.

Limitations: reactivity effect (finding 1) was reasoned from Svelte semantics, not executed. Scratch files: fix3r/run.txt, fix3r/orig.svelte.
