[REJECT]

# Gate 1, round 1: #2961, plan-r2.md

Snapshot: worktree `rerollmem`, HEAD ce6331f57 (tree clean; the plan was read at b71157ef6, and the only later change is the MC record). No code exists yet. "Executed" below means I ran it in scratch. Everything else is reading and reasoning. No vitest, build or type check was run.

The format, the reader/writer split, the damage rules and the purity rule held up. Two substantive defects remain. Both are small plan amendments and neither needs a different mechanism.

## Findings

### F1. SUBSTANTIVE, `defect`, fix-in-this-PR (PR 2). The memory budget of the verdict shadows stops being an upper bound for a converted chat

- **Governing contract.** `src/ts/storage/store2/saveEncoder.ts`, `shadowChargeOf`: a shadow is charged "an upper bound of the heap its tree pins". `SHADOW_TOTAL_BUDGET` is 64 MiB for all characters together. `verdictShadow.test.ts` ("the charge of %s is at least the heap it pins") guards the formula with measured shapes. MC-917 keeps a full copy per record in memory, so the tree does not shrink.
- **Input / reachable state.** The app loads a chat in today's form (each record then has its own strings), the person rerolls, and the save converts the chat. The next clean verdict calls `admitShadow`, which charges `acknowledgedBytesOf(previous, entry)`. That is the sum of the stored Ref lengths, `alt:k` included (`codec/scoped.ts`, `acknowledgedBytesOf`). Those lengths have just shrunk 6 to 11 times; the tree has not.
- **Expected.** Charge at least equal to pinned heap; a character over the budget is refused, as today.
- **Predicted** (executed: `g1r1-heap.cjs`, the measured synthetic chats, tree as the only holder of its strings, desktop Node 64-bit, real formula, the plan's own disk figures as the acknowledged bytes):

  | Chat | Pinned, one-byte / two-byte text | Charged today | Charged after conversion |
  |---|---|---|---|
  | small | 0.4 / 0.8 MiB | 1.1 | 0.8 |
  | heavy | 16.1 / 28.1 MiB | 37.3 | **12.0** |
  | extreme | 115 / 200.6 MiB | 253.6 (refused) | **61.2 (admitted)** |

  After a reload from pools equal texts are one string, and the same trees pin 3.9 to 5 MiB (heavy) and about 20 MiB (extreme). The charge is then high enough. The defect is limited to the session that converts, or that parks new records with their own strings.
- **Affected scope and size.** Memory only; no stored data and no verdict is wrong. While the character is resident, the live chat holds the same strings, so the extra cost is mainly the containers. Once the character is put back, the shadow alone holds the whole tree until the next `pruneShadows`. The code comment names this case as the reason bytes are charged in full. The extreme chat, refused today, is now admitted.
- **Why the plan misses it.** `saveEncoder.ts` is in no file table. The plan handles the same class of problem for the chunk memo, but not here. No test or mutant covers it.
- **Closure condition.** For a character with a converted chat whose records hold their own strings, the charge is at least the heap the tree pins. A test shows this for the heavy shape and fails on a writer without the fix. An extreme-sized character is still refused under the default budget (a small `verdictLimits.shadowBudget` may stand in). `verdictShadow.test.ts` passes unedited and is on the must-pass list.
- One possible fix, not required: `weighPlain` already walks the whole tree at admission. It can also add up string lengths, and the charge can use the larger of that sum and the stored bytes.

### F2. SUBSTANTIVE, `defect`, fix-in-this-PR (PR 1). An accepted pool item can throw out of the boot, with no recovery screen

- **Governing contract.** Plan I9 and the MC-16684 invariant "the profile and the chat open"; the plan's own table row "Any JSON value as a pool item: accepted"; `checkUnit`'s documented promise that it never throws.
- **Input / reachable state.** A pool unit with a valid frame and CRC whose item is valid JSON but has no canonical form: `{"text":"a","x":1e999}`, or a very deeply nested list. The app's writer never produces this, and random damage fails the CRC. It takes hand-made or third-party data, for example a crafted `.rtb`.
- **Expected.** The unit is treated as damaged, the kept rerolls that use it lose their saved memory, and the profile opens.
- **Predicted.** `parseChatAlt` accepts the item. `.rtb` verification judges units alone, so it accepts it too. `checkAltMemory` then calls `poolOf`, which computes `canonicalJson(item)` and throws inside `readTreeBytes`. `openStored` (`bootDispatch.ts`) turns only `CommitKeyRecheckError` into a stop there and rethrows everything else. The boot fails at every start without the recovery screen. In `readEntityBytes` only that character fails.
- **Evidence.** Executed with the real `canonicalJson.ts` (`g1r1-hostile.mjs`): `1e999` throws `CanonicalJsonError`; depth 1,000 and 3,000 succeed; depth 10,000 and 20,000 throw `RangeError`. The boot path is by reading.
- **Affected scope.** PR 1's reader; one profile that holds such a unit. It is not a new security exposure: a crafted `.rtb` can already stop a boot, but on the handled "assemble-failed" screen.
- **Closure condition.** An item whose id cannot be computed never makes `checkAltMemory`, `poolOf`, boot, character load or `.rtb` restore throw; the outcome is a damaged unit or an unresolved id. Tests cover `1e999` and a 20,000-deep list at boot and at character load. R2 as written ("accepted rows included") would pass with the defect present.

E1 to E4 block nothing; the revision can take them as numbered checklist items.

### E1. EDITORIAL, known-limitation. Two more consumers read stored size as a measure of work

- `sliceSizesOf` sums `alt:k`, and `slotPlanOf` packs members up to `SLICE_BYTES` (4 MiB stored) into one slot. For converted chats, 4 MiB stored can stand for several times that in text to canonicalise and hash.
- `characterPutBack.ts` defers a character above `LARGE_BYTES` (1 MiB restored). A converted character can fall below it and be judged on a non-quiet run.
- Neither breaks a hard bound: today one chat larger than 4 MiB is already read in a single slot. Name both in the plan and let D1 report the longest slot for several converted heavy chats in one character. By reading, not measured.

### E2. EDITORIAL. The list of existing tests that need an edit is incomplete

`codecChatAlt.test.ts:335` and `:357` build `{ v: 1, recs: ... as ChatAltUnit['recs'] }`. With `ChatAltUnit` a union these will probably no longer type-check. The plan names only 345 and perhaps 347. (Type reasoning, not compiled.)

### E3. EDITORIAL. Rules to state exactly

- Validation table: a `refs` store value that is not an object (number, string, list) has no row of its own. It should read "damaged".
- "Each item is copied for each record" should say for each occurrence. The same id twice in one list must give two objects, as `JSON.parse` does today. R4 tests only two records.
- Two different pool items with one id: the reader's behavior is unspecified. I2 suggests "unresolved".
- Section 7 says a PR 1 build writes back "a changed chat". Any loaded converted chat reads `dirty` there and is rewritten in today's form. This is harmless, but the sentence is wrong.
- R13 should limit "the asset filter stays exact" to the first export. In a second export after the pool Ref is gone, strict assembly widens the filter to all.
- The 1.4 to 2.1 % overhead is for the measured shape. At the 64-byte minimum and a single use, a list can grow by about 25 %.
- W15 is labelled guard, but its mixed-form cases cannot exist before PR 2. Those rows are "new rule".

### E4. EDITORIAL. Test gaps

- I8 and W8 cover only the unconverted chat. Add: a converted, untouched chat reads clean after a restart in whole, narrowed and sliced verdicts, with zero writes.
- Tolerant mode: a HypaV2 record with only one of `mainChunks` and `chunks` unresolved, in both orders. The whole store key must go.

## Ruling on the one-time conversion write

**Accepted; not a finding** (`accepted-limitation`, MC-16683). The plan's model gives 70,613, 996,694, 1,012,462 and 5,798,826 bytes, once per chat. The maintainer was told about 1 MB and 6 MB and chose this timing. It is larger than one reroll writes today, but it happens once, only when kept rerolls are being saved anyway, and later rerolls then write less than today. D1 must report the real figure; a value well above 1 MB or 6 MB goes back to the maintainer. The extra 1.4 to 2.1 % for a chat with a single kept reroll is disclosed and acceptable.

## Maintainer questions

None.

## Checked and found sound

Executed:

- **Worked example** recomputed independently in Python (`g1r1-vectors.py`): all ids, and V1 345/255098514, V2 185/2478083280, V3 211/4132512688, V4 63/2202663421, match.

By reading, per scenario:

1. **Wrong memory.** An absent key keeps the live memory and `null` deletes it, as the plan says (`parkedObject`, `setBranchField`). `assembleChat` is the only reader of record content; every other `.recs` use is a length.
2. **Damage.** Apart from F2, dangling ids after a restore are caught by `checkAltMemory`, which is needed: without it the boot stops as "assemble-failed". Flags, fallback, `referencedSet` and texts agree.
3. **Untouched chats and verdicts.** The probe is a function of the records and the previous units. `ReuseOnlyEncoder` and `CollectingEncoder` do need the overrides the plan gives them; `BasisEncoder` does not. Digests are flushed before every pass, verdict and fast forward. The surplus-unit rule is safe, because the unit maps are rebuilt without old `alt:k` identities.
4. **Token.** It is carried through `buildManifest`, `carryManifest`, restore build, sync pull, export closure, portable and commit key.
5. **Between the PRs.** PR 1 has no emitter, and the codec has not changed since 0.1.5 (`git diff` 038304591..HEAD touches only `commit.ts` and one test in store2).
6. **Round trip.** The list rules leave empty, mixed, string and `null` lists in full. `.bin` holds no kept rerolls.
7. **Hostile references.** Prototype keys are handled by `toPlainJson`. For size, see improvement 1.
8. **Tests.** The token-pinning tests are exactly the three named. The mutants I traced are killed by the named tests. The reproducer designs are plausible but, as the plan says, not demonstrated.
9. **"No change" list.** Restore points, GC, Node server, Rust and the sync folder are correct. `saveEncoder.ts` is the omission (F1).

MC-16684 record: its invariants hold in the design except on the F2 path.

## Non-blocking improvements

1. **Bound on expansion** (`advisory`). Repeated references let a tiny hostile unit grow without limit. Executed (`g1r1-expand.mjs`): 38,010 stored bytes became 252 MiB of heap, and 134,010 became 739 MiB in 2.1 s. Benefit: a crafted `.rtb` cannot exhaust memory this way. Cost: a limit could one day refuse real data; real chats expand about 17 times. A known limitation is acceptable, since such a file can already stop a boot.
2. **Repeated notice** (`advisory`). After restoring an `.rtb` whose pool Ref is gone, the start notice returns until that chat is saved. Benefit of a fix: less noise. Cost: extra state for a rare case. One line in the PR body is enough.

## Simpler path (MC-777, advisory)

None found that removes the failure class. A table inside each record unit is simpler and would remove the dangling-id class, but the plan's own figures (not re-run here) show one reroll then writes 0.57 to 1.4 MB at the unit sizes that reach 94 %. Pointing into the live memory is simpler and smaller, but MC-16682 rejected it. F1 and E1 share one structural cause: stored size stands in for memory and work. If a third consumer appears, one "expanded size" figure per chat, kept beside the encoding, would be cleaner than separate corrections.

## Artifacts

All in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/rerollmem/`: `gate1-r1.md`, `g1r1-vectors.py`, `g1r1-hostile.mjs`, `g1r1-canonicalJson.mjs`, `g1r1-expand.mjs`, `g1r1-heap.cjs`, `g1r1-heap.log`, `g1r1-charge.cjs`, `g1r1-types.txt` (empty). No repository file was changed.
