STATUS: PLAN READY

Plan r3 for #2961 (Tier 2, critical contract: saved format), after Gate 1 round 1 rejected r2 (`gate1-r1.md`). It can be read without r2 or the review. Read at HEAD ce6331f57; its source files equal b71157ef6. Paths without a prefix are under `src/ts/storage/store2/`, test files under `src/ts/storage/tests/store2/`. Line numbers are for this HEAD only; none may enter code or tests.

## What changed since r2

| Finding | Answer | What changed | Where |
|---|---|---|---|
| F1, memory charge too low for a converted chat (PR 2) | ADDRESSED | The charge of a character with a converted chat counts the text and numbers its tree really holds. Other characters are charged exactly as today | Section 4 "Memory charge", I12, A14, W22 to W24, N16 to N19 |
| F2, a pool item without an id throws out of the boot (PR 1) | ADDRESSED, and wider than the finding | One item rule in the parser makes such a unit damaged. It also covers a second path the review did not name: an item nested 1,001 to about 3,000 deep has an id, but copying it throws | Section 1 "Item rule", section 3, I13, A15, R16, M17 to M20 |
| E1, two more users of stored size | ADDRESSED as known limitation | Both named, with their sizes; D1 reports them | Section 4 "Stored size as a measure", Risks |
| E2, incomplete list of tests to edit | ADDRESSED differently | `ChatAltUnit` keeps its name and shape, and the union gets a new name. Lines 335 and 357 then need no edit | Section 2 "Type barrier", "Existing tests" |
| E3, exact rules | ADDRESSED; one of the seven corrected | See the next table | Sections 1, 2, 3, 5, 7 |
| E4, test gaps | ADDRESSED | A converted chat after a restart; HypaV2 with one list lost | W25, R7, M23 |
| Improvement 1, bound on expansion | Not added, known limitation | A limit in the format could never be removed and might refuse real data. Only a hand-made file reaches it, and such a file can already stop a boot | Risks |
| Improvement 2, repeated notice | Not added, known limitation | It ends with the first save of that chat. Extra state for this rare case is not worth it | Risks |

| E3 item | Result of the check against source |
|---|---|
| A `refs` store value that is not an object | Right. New row in the validation table |
| Copy per occurrence, not per record | Right. Section 2, R4, M21 |
| Two different items with one id | Right, it was unspecified. Now "unresolved" (section 2, R17, M22) |
| Section 7, which chats a PR 1 build writes back | Right. Sentence corrected |
| After the pool Ref is gone, a second export widens the asset filter to all | **Only partly right.** `ReferencedSetBuilder.resolve` (`rtb/referencedSet.ts:163-196`) assembles a character only when its asset or inlay list is unusable (stale, newer, malformed or overflowed). With usable lists the second export stays exact. R13 tests both cases |
| Overhead up to about 25 % at the 64-byte minimum | Right: 16 bytes of id per 64 bytes of item. Section 5 |
| W15 mixes guard and new rule | Right. Split |

## Summary

- Today every kept reroll stores a full copy of the chat's memory inside a type 25 unit. The new form stores each memory item once per chat in "pool" units, and each kept reroll names its items by content id. The chat core and the live memory are never used to read a kept reroll (MC-16682).
- Two PRs (MC-16684). PR 1 teaches the app to read the form and to survive damage; it changes no stored byte. PR 2 writes the form.
- Modelled result: 76.9 / 94.5 / 95.0 / 95.1 % of the extra bytes gone (small / heavy / bursts / extreme). Required: at least 75 % in the small chat and 90 % in the others. Below that: stop and report.
- An existing chat converts the next time its kept rerolls change (MC-16683). An unconverted chat is encoded once per save, as today.
- A damaged pool unit costs only the saved memory of the kept rerolls that use it. A pool item the app could never have written makes its unit damaged; it never stops the start.
- The smaller stored size no longer lowers the memory charge of the verdict copies.
- From the first converted chat on, 0.1.3 to 0.1.5 refuse that store and change nothing (MC-16681).
- The mechanism, the format, the vectors V1 to V4 and the PR split are those of r2. No open maintainer question.

## Requirements and scope

Decisions, all `Kind: product ruling`: MC-16680 (build it), MC-16681 (older versions may refuse; one release; stated in the release notes), MC-16682 (separate shared copy), MC-16683 (conversion trigger), MC-16684 (two PRs, reader first; accepted risk of one damaged shared block). Also binding: MC-917 (each kept reroll has an independent copy in memory), MC-350, MC-774, MC-223, MC-175.

**Workflow.** A person rerolls, swipes or branches. The next save stores that chat smaller. Nothing else in the app looks different.

**In scope:** the lists `summaries` in `mem.hypaV3Data`, and `mainChunks` and `chunks` in `mem.hypaV2Data`, of the records in `chat.alt`.

**Not in scope, stored as today:** script variables, SupaMemory text, `lastMemory`, `scopedMemory`, HypaV3 `metrics`, the memory use of the open page, and any conversion at boot or in the background.

**No change:** `.bin`, the in-memory chat, unit types, the Refs table, garbage collection, restore points, the sync folder, the Node server, Rust.

## Approach and stages

### 1. Stored form (the format text both PRs are built from)

All units stay type 25 and stay named by the chat entry's `alt` list. The writer puts record units first and pool units after; the reader accepts any order.

| Unit | Body | Count in the Ref (4th element) |
|---|---|---|
| Record unit, today's form | `{ v: 1, recs: [record, ...] }` | number of records, at least 1 |
| Record unit, new form | `{ v: 2, recs: [stored record, ...], refs: [entry, ...] }` | number of records, at least 1 |
| Pool unit | `{ v: 2, recs: [], pool: [item, ...] }` | 0 |

- `refs[i]` belongs to `recs[i]`. It is `null` (the record is stored in full) or an object `{ <store key>: { <list key>: <ids> } }`. The path is `mem.<store key>.<list key>`.
- `<ids>` is one string of 16-character ids without separators. Lists already store hash stems this way (`isHashStemRun`, `format/assetRefKey.ts`).
- **Id of an item:** the first 16 base64url characters (96 bits) of the SHA-256 of the item's canonical JSON as UTF-8.
- Each replaced list is `null` at its own key in the stored record. Decoding puts the list back at that key, so key order is the same as today's.
- The pool holds every referenced item, including items the live memory also holds. It stores no ids; the reader computes them. An id therefore resolves to exactly its content or to nothing.
- References are never inside user data, so user data that contains `refs`, `pool` or an id-like string stays plain content.
- New token `REQ_CHAT_ALT_SHARED = 'chat-alt-shared'`, required by every manifest that names a pool unit. `v: 2` is a second barrier (`gateV`, `format/schema.ts:246-251`). `BODY_V` stays 1; only type 25 accepts 2.

**Why the target is generic.** The reader has no list of known store or list keys. Items may be any JSON value that passes the item rule below. A list added later is then only a writer change, and a release with this reader can already read it. Two limits belong in the format comment:

- a target must be a list directly inside a store under `mem`;
- the store's absent key must mean "not parked", because that is what a damaged pool leaves behind.

**Worked example** (made with `node:crypto` and `node:zlib` only; `r2-vectors.cjs`, `r2-vectors.log`):

```
V1 {"recs":[{"a":1,"m":{"chatId":"r-1","data":"kept","role":"char"},"mem":{"hypaV3Data":{"metrics":{"lastRandomSummaries":[1]},"summaries":null},"lastMemory":"m-2"},"p":"m-3"},{"a":2,"m":{"chatId":"r-2","data":"next","role":"char"},"p":"r-1"}],"refs":[{"hypaV3Data":{"summaries":"0oYLyJ-2-8CsqSLgPtCvJtpb5IlMnhKI"}},null],"v":2}
V2 {"pool":[{"chatMemos":["m-1","m-2"],"isImportant":false,"text":"First summary."},{"chatMemos":["m-3"],"isImportant":false,"text":"Second summary."}],"recs":[],"v":2}
V3 {"recs":[{"a":3,"m":{"chatId":"r-3","data":"later","role":"char"},"mem":{"futureStore":{"notes":null}},"p":"m-3"}],"refs":[{"futureStore":{"notes":"_8MqB9EOSNVBrrH2_8MqB9EOSNVBrrH2"}}],"v":2}
V4 {"pool":["a plain string"],"recs":[],"v":2}
```

Framed length and payload CRC32: V1 345, 255098514. V2 185, 2478083280. V3 211, 4132512688. V4 63, 2202663421. V3 and V4 are the "list added later" case.

**Item rule.** A pool item is valid when every number in it is finite and its lists and objects are nested at most 512 deep (`POOL_ITEM_MAX_DEPTH`; the item itself is level 1). One exported function `isPoolItem(value)` in `format/schema.ts` decides it with an explicit stack, not with recursion, so it cannot throw. It has two users:

- the parser: a pool unit with an invalid item is damaged;
- the writer: a list with an invalid item stays in full. So the app never writes a unit that its reader refuses.

Why these two limits (run against the real functions, `r3-hostile.log`):

| Item | Computing its id (`canonicalJson`) | Copying it (`toPlainJson`) |
|---|---|---|
| `{"text":"a","x":1e999}` | throws `CanonicalJsonError` | works |
| nested 512, 992 or 1,000 deep | works | works |
| nested 1,001, 2,000 or 3,000 deep | works | throws `CodecInputError` |
| nested 20,000 deep | throws `RangeError` | throws `CodecInputError` |
| `__proto__` key, `toJSON` key, lone surrogate, `-0`, `null` | works | works |

**Can the rule refuse real data?** No. Everything the app stores has passed `toPlainJson`, which turns a non-finite number into `null` and refuses more than 1,000 levels counted from the character. An item sits eight levels down, so the app can hold at most 992 levels (run: 992 works, 993 throws). A list with items between 513 and 992 levels stays in full by the writer's rule. The check costs 0.35 ms for a pool of the extreme chat's size. The limit is part of the format: raising it later would need a new token.

**Validation in `parseChatAlt`** (`format/schema.ts:558`):

| Case | Result |
|---|---|
| `v` above 2 | too-new |
| `v: 1` with empty `recs`, or with a `refs` or `pool` key | damaged |
| `v: 2` with both or neither of `refs` and `pool` | damaged |
| `refs` not a list, of another length than `recs`, or with empty `recs` | damaged |
| `pool` not a list, empty, or with non-empty `recs` | damaged |
| A `refs` entry that is neither `null` nor an object; an entry or a store object without a key | damaged |
| A store value inside a `refs` entry that is not an object (number, string, list, `null`) | damaged |
| `<ids>` not a string that matches `^(?:[A-Za-z0-9_-]{16})+$` | damaged |
| A target whose record has no `mem` object, whose store is not an own object, or whose list is not an own `null` | damaged |
| A record that fails `isAltRecord` | damaged, as today |
| Any store key or list key, `__proto__` included | accepted |
| Every entry of `refs` is `null` | accepted |
| The same id twice in one list, equal pool items, a pool item nothing names | accepted |
| A pool item that fails the item rule | damaged |
| Any other JSON value as a pool item | accepted |
| Other unknown top-level keys | kept, as today |
| An id that no pool unit of the chat holds | not visible in one unit; see section 3 |

`v: 1` with `refs` must be damaged. Read as today's form, it would hand `summaries: null` to the app.

### 2. Reading (PR 1)

New file `codec/altMemory.ts`:

- `poolOf(units, idOf)`: id to item, over the pool units of one chat. If two items with different canonical text have one id, that id counts as unresolved; equal items are fine. `idOf` defaults to the real function and is a parameter so that a test can force the case.
- `resolveAlt(units, onLost)`: the records of all record units, in order, with every list put back. Each item is copied for each **occurrence** with `toPlainJson` (`codec/normalize.ts:35`), which keeps a `__proto__` key. An id that stands twice in one list gives two objects, as `JSON.parse` does today. No record shares an object with another record or with the pool (MC-917).
- `firstUnresolved(units)`: the index of the first record unit with an id the pool lacks. It uses the same `poolOf`, so the check and the assembly cannot disagree.

`assembleChat` (`codec/chat.ts:208`) is the only place that reads record content; every other use of `.recs` in the store reads its length. It keeps its signature, gets one more optional argument, and calls `resolveAlt`:

- **Strict (default):** an unresolved id throws `CodecAssembleError`.
- **Tolerant:** a record with an unresolved id in store S loses the key `mem.S`, also when another list of S resolves (HypaV2 has two). Its message, its other stores and every other record stay. The key is removed. It is never `null`, empty or shortened.
- `alt` is set only when at least one record exists. Pool units alone give a chat without `alt`.

Neither function guards against an item that throws: the parser is the one place that decides it, and every unit body in both functions comes from the parser.

**Type barrier.** `ChatAltUnit` stays what it is today (`v: 1`, `recs: AltRecord[]`). The new union `ChatAltBody` is `ChatAltUnit`, the `refs` form or the pool form. `parseChatAlt`, `UnitBody` and the `alt` argument of `assembleChat` use the union; `SplitChat.alt` keeps `ChatAltUnit[]`. The casts in `codec/assemble.ts` and `leafFallback.ts` name the union. The records of the `refs` form are `StoredAltRecord`, an interface whose only member is a unique symbol. It cannot be assigned to `AltRecord`, `JsonObject` or `JsonValue`, so `flatMap(unit => unit.recs)` into the chat no longer compiles. Only `resolveAlt` converts it. (From the type rules, not compiled; `pnpm check` proves it in PR 1.)

### 3. Damage (PR 1)

**The count rule.** A Ref in `chats[].alt[]` with count 0 names a pool unit; any other count names a record unit. The count is checked against `recs.length` in every read (`codec/assemble.ts:93`), and 0 is already a legal count (`readChunkRef`, `format/schema.ts:213-217`). One exported helper `altPartOf(ref)` in `treeBytes.ts`, over `isAltPoolRef(ref)` of `format/schema.ts`, answers `'altMemory'` for 0 and `'alt'` otherwise. `ChatPart` gains `'altMemory'`.

| Place | Rule |
|---|---|
| `leavesOf` (`treeBytes.ts:569-571`) | the flag's part is `altPartOf(ref)`, known before any body is read |
| New `checkAltMemory`, after `checkChunkCounts` in the boot read (`:413`) and in `readEntityBytes` (`:467`) | For each chat with `alt`: skip it if one of its count-0 Refs has no checked body (already flagged). Otherwise, if `firstUnresolved` finds a unit, add an `altMemory` flag, `why: 'missing'`, with that record unit's key. The unit's bytes are **not** withheld |
| `readEntityBytes` (`:471`) | `droppedAlt` holds both parts, so the character opens. The "moved" check and the withheld restore basis (`residency.ts:392`) then apply unchanged |
| `createLeafFallback` (`leafFallback.ts:157-168`) | Skip a unit whose key has a flag other than `altMemory`, and a count-0 unit whose key has an `altMemory` flag. A record unit named by an `altMemory` flag is **not** skipped. Assemble a chat with any `altMemory` flag in tolerant mode, every other chat strictly |
| `rtb/referencedSet.ts:245` | the flag's part is `altPartOf(ref)` |
| Fast forward | strict, unchanged. A throw parks with reason `prepare` and writes nothing (`fastForward/index.ts:311-324`) |

`checkAltMemory` is needed because an `.rtb` made with a damaged pool unit leaves that unit out, and the restore then removes its Ref (`rtb/restoreBuild.ts:161-178`). The ids dangle and nothing is flagged. Without the check, the strict throw at boot stops the whole profile (`bootDispatch.ts:357-359`).

**Where an invalid pool item is met.** The parser is reached for type 25 only through `checkUnit` (`codec/assemble.ts:58`), which documents that it never throws. All its callers have an answer for `damaged` (read, not run):

| Caller | Result for a unit with an invalid item |
|---|---|
| Boot read and character load (`treeBytes.ts:226`) | flag `altMemory`, `why: 'damaged'`; the bytes leave the source, so nothing reads them again; `checkAltMemory` skips the chat because a pool Ref has no checked body |
| Assembly (`readChecked`) | not reached: the fallback skips the flagged unit |
| Fast forward (`fastForward/read.ts:87`, `:179`, `:314`) | parks with `structure`, as for any damaged unit |
| `.rtb` export (`rtb/unitCheck.ts:28`, `rtb/exportClosure.ts:290-303`) | the unit is left out and named, because the alternatives row may be omitted |
| `.rtb` verification before a restore (`rtb/unitCheck.ts:105`, `src/ts/drive/rtb/rtbVerify.ts:238-247`) | the file is refused as damaged before anything is written |

Garbage collection, recovery, the base index, `checkTree`, the sync folder and `rtb/restoreBuild.ts` parse only units that name other units, never type 25. If a sync pull brings such a unit, the next open flags it.

`.rtb` export needs no other rule. It assembles a character only when its asset or inlay list is unusable. If that assembly fails, the filter widens to all files, with a notice (`rtb/referencedSet.ts:183-196`). That can happen in a second export after the pool Ref is gone.

**What an absent key means.** `parkedObject` answers `undefined` for it and the chat keeps its current memory. For `null` it answers `null`, and `setBranchField` then **deletes** the current memory (`src/ts/process/chatTree.ts:406-409`, `:464-465`, `:476-481`).

**What the person sees:**

| Damage | At start | When the character is loaded later |
|---|---|---|
| Pool unit damaged or missing | new line, "damaged" or "missing" | new notice |
| Pool Ref gone (restored `.rtb`) | new line, "missing" | new notice |
| Record unit damaged or missing | today's line (alternative replies) | today's notice |
| Both kinds in one chat | both lines | one alert with both texts |
| A chat core or message chunk, with or without the above | today's plain line with the number of parts | refused, as today |

Drafts for the implementer (`ui-copy.md` applies; the translator writes the seven locales, MC-058):

- `flaggedChatAltMemoryLine`: "{chat}: the memory saved with its alternative replies is {state}; the conversation itself is intact". It makes no claim about the replies, so it is also true beside today's line.
- `coldStorageAltMemoryDropped`: "The memory saved with the alternative replies of these chats of {character} could not be read and was left out: {chats}. If you show one of these replies, the chat keeps its current memory."
- `rtbExportUnitsLeftOut` (`src/lang/en.ts:5591`) says a left-out item is "a task preset or alternative reply". Reword it to include the memory of alternative replies.

`flaggedLists` (`ui/bootText.ts:268-273`) keeps its states per part instead of per chat, so each line shows its own state. `announceDroppedAlt` (`src/ts/process/coldCharacterRestore.ts:177`) groups by part.

### 4. Writing (PR 2)

**Input.** `splitChat` returns the records as one unsealed `v: 1` unit (none for an empty list). `SplitChat.alt` keeps its type, so the three write-side `assembleChat` calls (`codec/split.ts:616`, `:654`, `:821`) and the asset and inlay derivation keep working on plain records. `chatUnitsOf` (`codec/split.ts:825`) seals, because only it can see the previous encoding.

**Which lists are shared.** Writer table: `hypaV3Data.summaries`, `hypaV2Data.mainChunks`, `hypaV2Data.chunks`. A list is replaced when all of these hold:

1. it is non-empty and every element is a plain JSON object that passes `isPoolItem`;
2. its elements average at least 64 bytes of canonical JSON (`ALT_SHARE_MIN_MEAN_BYTES`).

An item in k records costs k times its size today, and its size once plus 16 bytes per record in the new form. With k = 2 the break-even is 32 bytes; 64 leaves room for frame and Ref. In HypaV2, `chunks` holds single paragraphs (`src/ts/process/memory/hypav2.ts:627-638`), so a list of very short ones stays in full. Every other value (missing, `null`, empty, mixed, a string, a plugin's own shape) also stays in full.

**Choice of form,** per chat, in this order:

1. No list qualifies: today's form, sealed and put exactly as today.
2. The today-form units are the previous encoding's units, all of them and no more: keep those units.
3. Two different texts give one id: today's form. The id function can be injected, so a test can force this.
4. Otherwise the new form. Every record unit is then `v: 2`.

**The probe (step 2)** is one new sink method, `reuseAll(family, type, units)`:

- `units` is a lazy sequence of today-form bodies, each with its already written canonical text.
- For position k it takes the previous unit at `<family><k>`, compares the framed length first, and only then frames and digests (`isSameUnit`).
- At the first difference, or when the previous encoding still has a unit at `<family><n>`, it returns `null` and has recorded nothing.
- If all match, it records all of them as reused, so nothing is encoded again.
- It returns `null` at once without a previous encoding.

Cost: an unconverted chat pays one canonical text, one frame and one digest per unit. Today it pays the canonical text twice, in `sealChunks` and in `encodeUnit`. A converted chat pays at most the canonical text of its first today-form unit.

`Encoder` forwards to its sink. `ReuseOnlyEncoder` and `CollectingEncoder` (`codec/scoped.ts:1151`, `:1173`) must override it with their own sinks, because their base sink has an empty unit map (`:1155`, `:1179`). `BasisEncoder` needs nothing.

**Sealing and putting.** The rule inside `sealAnchoredJson` (`codec/chat.ts:122`) becomes a function over texts that messages and alternatives share; message bytes do not change. A record's text for sealing is its canonical JSON plus that of its `refs` entry. The pool is sealed in first-use order. New-form units go through `putReusing` with the family `<chat>:alt:`, position k across both kinds. Alternatives have their own constant `ALT_SEALING` (2,048 / 32,768 / 131,072), so tuning message chunks later does not rewrite them.

**Chunk memo: type 25 bypasses it.** It charges two bytes per character with a cap of 16 MiB per character card (`codec/chunkMemo.ts:7`, `:18-20`). In the extreme chat the alternatives (5.8 MB) and the messages (about 3 MB) would together be charged about 17.7 MB, over the cap of 16.8 MB, and message chunks would drop out. Without the memo, alternatives are framed and digested on each save, as today, over 5.8 MB instead of 97 MB.

**Memory charge** (F1; `saveEncoder.ts:488-513`, `:956-977`). The idle check keeps a plain copy of a clean character (a verdict shadow). `shadowChargeOf` promises an upper bound of the heap it holds, and all shadows share 64 MiB. The charge starts from stored bytes, which shrink 6 to 11 times in the larger chats, while the copy does not (MC-917). New rule:

- `weighPlain` also adds up `text` (the length of every string value) and `scalars` (values that are no string, list or object). It already visits each of them.
- For a character with at least one count-0 `alt` Ref: `bytes = max(stored bytes, text + 13 * scalars)`.
- For every other character: `bytes = stored bytes`, as today.
- `shadowChargeOf(bytes, strings, containers)` keeps its formula.

Why this is an upper bound:

- V8 stores a string with one or two bytes per unit, and the formula charges 2.2. The header and the slot are in its 32 bytes per string.
- A number inside a list costs up to 28 bytes on 64-bit Node (a box of 16 and a slot of up to 12); 13 units give 28.6. Without this part, a plugin's list of numbers is charged 3.7 MiB and holds 91.4.

Measured with the real `toPlainJson`, the copy as the only holder of its strings, desktop Node 26 64-bit, model sizes as stored bytes (`r3-charge.cjs`, `r3-charge.log`), in MiB:

| Chat, each record with its own strings | Heap held, one-byte / two-byte text | Charged today | After conversion, stored bytes alone (r2) | **After conversion, this plan** |
|---|---|---|---|---|
| small | 0.5 / 0.9 | 1.1 | 0.8 | 1.0 |
| heavy | 17.2 / 29.3 | 37.3 | 12.0 | **35.4** |
| bursts | 19.1 / 32.4 | 41.3 | 12.9 | **39.3** |
| extreme | 116.6 / 202.2 | 253.6, refused | 61.2, admitted | **241.6, refused** |
| 40 lists of 1,536 numbers, 60 records | 91.4 | 153.1, refused | 3.7, admitted | **101.6, refused** |

- **Cost at admission:** none measurable. The walk takes 23.5 ms before and 22.4 ms after in the extreme chat, 3.7 and 3.3 ms in the heavy one (two-byte text, median of five).
- **Unconverted characters** take the old path unchanged, so none is newly refused. Without that condition a character full of short numbers could be: `0,` is 2 stored bytes and would count 13.
- **Converted characters** are charged a little less than before their conversion in all measured shapes. Only one made mostly of short numbers can be charged more.
- **After a reload** the records share their strings and hold much less (6.1 and 25.9 MiB in the heavy and extreme chat). The charge stays as high as today, because JavaScript cannot tell a shared string from an equal one. The charge may be too high, never too low.

**Stored size as a measure.** F1 and E1 have one cause: stored size used in place of memory or work. I searched `src/ts/storage`, `src/ts/process/memory`, the cold-storage files, `chatTree.ts`, `prereroll.ts`, `src/ts/drive`, `src/ts/gui` and `src/lib` for size limits, for uses of a Ref's length and for uses of the byte totals of reads. In `src-tauri/src` and `server` I searched only for uses of alternatives, and found none: both handle units as whole byte blocks. Result:

| Place | What the size decides | Effect of the smaller size |
|---|---|---|
| `shadowChargeOf` | memory budget | F1, fixed above |
| `sliceSizesOf`, `slotPlanOf`, `sliceStatus` (`codec/scoped.ts:1491`, `saveEncoder.ts:1175-1218`) | how many chats one slot of the idle check reads: 4 MiB stored | Known limitation. 4 MiB stored can stand for up to about 11 times as much text. The slot hands control back between chats but copies all its chats in one stretch; copying the whole extreme tree took 0.11 to 0.14 s here. Today one large chat is already read in one slot |
| the same, combined with the fixed charge | a character refused a shadow whose stored size is at most 4 MiB is checked whole, not in slices | Known limitation, rare. The existing path handles it (test T-S8). On a visible page a clean character is still checked at most once per 30 s, as with slices |
| `characterPutBack.ts:249` (`LARGE_BYTES`) | a character above 1 MiB restored is put back only when the page is quiet | Known limitation. A converted character can fall below the limit, and its check runs in one stretch. At the extreme chat's ratio, 1 MiB stored is about 11 MiB of text |
| `codec/chunkMemo.ts` | charges real text length | none; type 25 does not use it |
| Digest queue (`residency.ts:138`), upload batches, base index, `.rtb` and sync windows | limit the stored bytes they hold | none, exact |
| `restoredBytesOutside`, `sliceBytes`, `framedBytes` | measurement builds only | figures become smaller |
| Import and restore size warnings (`storeImport.ts:496`, `importEstimate.ts:40`) | time to copy a file | none, the work follows the stored size |
| Resident planning at start, `.bin` export, Rust, Node server | do not use the stored size of alternatives | none |

No further use needs a change. So there is no "expanded size" figure per chat: the charge can read the tree it already walks, and the other two are scheduling hints that change no verdict and no stored byte. Reopen this if D1 finds a slot or a put-back check of a converted character that takes longer than the extreme chat's check takes today.

**Token.** `chatUnitsOf` sets `encoder.chatAltShared` for the new form, and `emitCarriedChat` (`codec/split.ts:451-454`) sets it when a carried Ref has count 0. `buildManifest` turns it into the token. `carryManifest` never lowers it (`codec/manifest.ts:64`).

**Which units a save writes in a converted chat:**

| Action | Type 25 units written |
|---|---|
| Reply added; live summary added, edited, deleted or replaced | none |
| Last reply rerolled | the last record unit, or a new one; the last pool unit when the reroll parks a summary the pool lacks |
| Record leaves the middle | the record units up to the next seal point, and a pool unit if an item is no longer used |
| First conversion | all, once |

### 5. Numbers

Model `r2-model.cjs` (results in `r2-model.log` and `r2-model.json`): the same synthetic chats as `measure.json`, not the real codec. "Apart" is the form the senior challenge measured.

| | small | heavy | bursts of 5 | extreme |
|---|---|---|---|---|
| Disk today | 423,040 | 14,394,726 | 15,931,174 | 101,053,536 |
| Disk without memory copies (floor) | 240,633 | 1,644,490 | 1,653,949 | 4,621,215 |
| Disk, "apart" | 283,153 | 2,372,011 | 2,405,327 | 9,528,916 |
| Extra removed, "apart" | 76.7 % | 94.3 % | 94.7 % | 94.9 % |
| **Disk, exact form of this plan** | 282,828 | 2,344,884 | 2,374,242 | 9,350,163 |
| **Extra removed, exact form** | 76.9 % | 94.5 % | 95.0 % | 95.1 % |
| Extra removed, same chats in HypaV2 shape | 78.3 % | 94.2 % | 94.5 % | 95.4 % |
| **Required** | **75 %** | **90 %** | **90 %** | **90 %** |

Type 25 bytes written per action, today / this plan:

| Action | small | heavy | bursts of 5 | extreme |
|---|---|---|---|---|
| Last reply rerolled | 124,384 / 49,124 | 197,315 / 41,944 | 194,544 / 42,046 | 494,961 / 31,029 |
| Older kept answer shown | 385,507 / 197,554 | 1,360,818 / 1,150,668 | 15,772,869 / 1,113,554 | 99,412,173 / 2,877,188 |
| Kept reroll removed from the middle | 200,225 / 43,822 | 10,308,867 / 21,137 | 10,148,682 / 69,313 | 72,854,423 / 0 |
| Reply added, live memory changed | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| First conversion, once | – / 70,613 | – / 996,694 | – / 1,012,462 | – / 5,798,826 |

Two costs above today's:

- The one-time conversion. The maintainer was given about 1 MB and 6 MB (MC-16683).
- A chat with a single kept reroll stores 1.4 to 2.1 % more for its alternatives (561 bytes to 7 KB), because nothing repeats yet. This is for the measured shape. A list whose items are used once and average the 64-byte minimum grows by about 25 % (16 bytes of id per item).

A reroll's write varies with where the seal points fall. Its limit is one record unit of at most 131 KB (or one larger record) plus one pool unit.

### 6. Why PR 1 can be trusted while nothing writes the form

1. **Vectors by hand.** V1 to V4 and a damaged variant go into `goldenVectors.ts` as payload text and hex from its `oracleFrame`. Ids come from `node:crypto`.
2. **A test-only builder** `sharedAltFixture.ts` turns plain records into new-form units. It follows section 1, has its own key sorter, `node:crypto` and `node:zlib`, and imports nothing from `codec/` or `format/canonicalJson`. It replaces the type 25 units of a tree the real encoder made, then re-frames the shard and manifest. All damage tests use it.
3. **No stored byte changes.** PR 1 captures the today-form units of a chat with memory as a fixture before any edit, and the encoder must still produce them. `codec/` and `format/` do not differ between 0.1.5 (038304591) and this HEAD (`git diff --stat`: only `commit.ts` and one test in `store2`), so the capture is the 0.1.5 output (MC-329).
4. **No emitter.** A test asserts that no tree the encoder builds carries the new token or a count-0 `alt` Ref, for every profile in `codecFixtures`.

**What PR 2 must prove against PR 1:** the writer's units for the records of V1 and V2 equal the vectors byte for byte. For seeded random chats, the writer's bodies hold the same records, refs and pool as the builder's. PR 2 may not edit a vector or the builder. If they disagree, it stops and reports.

### 7. If a release is cut between the two PRs

It would be harmless. No build writes the form, so no store and no `.rtb` of a user holds it, and every byte is as in 0.1.5. If such a build later meets a store written by PR 2's build:

- it opens and shows it in full;
- every converted chat it loads reads as changed, because this build would encode it in today's form. It is written back in that form without loss, also when the person changed nothing, and the token stays;
- fast forward over a converted chat parks with `oracle` and undoes, because this build would encode the chat differently.

It would still break MC-16681 and MC-16684 (one release), so lane A holds the release until PR 2 is merged. PR 2 can be reverted alone. PR 1 can never be reverted after PR 2 has shipped.

## Expected files

**PR 1, reader** (about 360 lines of code, 35 of locale text, 580 of tests):

| File | Change | Lines |
|---|---|---|
| `format/versions.ts`, `format/types.ts` | token in `KNOWN_REQ`, `ChatAltBody` union, `StoredAltRecord` | +45 |
| `format/schema.ts` | `parseChatAlt`, `gateV` with a maximum, `isPoolItem`, `isAltPoolRef` (count 0) | +85 / -8 |
| `codec/altMemory.ts` (new) | ids, pool, resolver, check | 110 |
| `codec/chat.ts`, `codec/assemble.ts`, `codec/index.ts` | `assembleChat` resolves; one cast; exports | +21 / -5 |
| `treeBytes.ts` | part, helper, `checkAltMemory`, `droppedAlt` | +45 / -4 |
| `leafFallback.ts`, `rtb/referencedSet.ts` | skip rule, tolerant mode, part | +20 / -4 |
| `ui/bootText.ts`, `src/ts/process/coldCharacterRestore.ts` | texts by part | +40 / -12 |
| `src/lang/en.ts` and 7 locales | two keys, one rewording | about 4 each |
| `goldenVectors.ts`, `sharedAltFixture.ts` (new), `codecChatAltShared.test.ts` (new), today-form fixture (new), extended files | tests | about 580 |

Of the files of running tickets, PR 1 needs only the language files (#2939). It edits none of `codec/split.ts`, `codec/scoped.ts`, `codec/reuse.ts`, `fastForward/prepare.ts` or `src/ts/drive/sync/**`.

**PR 2, writer** (about 250 lines of code, 120 of harness, 550 of tests). It starts from main after PR 1 and #2939 have merged:

| File | Change | Lines |
|---|---|---|
| `codec/altShare.ts` (new) | list table, share, pool, collision | 100 |
| `codec/chat.ts`, `codec/chunkParams.ts` | shared sealing function, lazy today-form units, unsealed `SplitChat.alt`, `ALT_SEALING` | +35 / -15 |
| `codec/reuse.ts` | `reuseAll`, memo bypass | +50 |
| `codec/split.ts` | `chatUnitsOf`, flag, forwarding | +40 / -8 |
| `codec/scoped.ts`, `codec/manifest.ts` | two overrides, token part | +14 |
| `saveEncoder.ts` | `weighPlain` adds text and scalars, `admitShadow` uses them for a character with a count-0 `alt` Ref, comments of both and of `shadowChargeOf` | +20 / -4 |
| `Agents/Tools/save-gen/reroll-memory-size.harness.ts` | actions, HypaV2 row, assertions, times, slot and put-back times | +120 |
| `codecAltSharedWriter.test.ts` (new), `verdictShadowShared.test.ts` (new) and extended files | tests | about 550 |

PR 2 overlaps #2939 in `split.ts`, `scoped.ts` and `saveEncoder.ts` (checked with `git diff --name-only main...claude/wsconflict`). It adds no language key and edits nothing under `src/ts/drive/sync/**` (#2586).

## Invariants and compatibility

- I1. For every chat, the decoded new form equals the decoded today form, in content and in `JSON.stringify` text.
- I2. An id resolves to exactly its content, or the read says so. A kept reroll never gets a wrong, shortened, empty or `null` memory (MC-16684). The chat core is never consulted (MC-16682).
- I3. Decoded records share no object with each other or with the live memory (MC-917).
- I4. A stored record cannot reach the app unresolved. One function converts it, and the type enforces that.
- I5. Every tree that names a count-0 `alt` Ref carries the new token, and the token is never lowered.
- I6. **Purity.** The form and bytes of a chat's alternatives depend only on its records and on the previous encoding's alternatives units of that chat. The verdicts and the fast-forward oracle rely on this: they compare Refs and digests (`codec/scoped.ts:1333-1339`, `fastForward/prepare.ts:1026-1034`).
- I7. The writer never writes into its input. `normalizeCharacterFromPlain` promises the caller a tree it "keeps and compares later" (`codec/split.ts:637-641`). Placeholders go into copies.
- I8. An unchanged old-form chat encodes to its own units, once: no write, no token, "clean" in the whole, narrowed and sliced verdicts. The same holds for an unchanged converted chat after a restart.
- I9. A damaged or missing pool unit costs only the saved memory of the kept rerolls that use it. The profile and the chat open, every message and the current memory stay, and the person is told (the invariants of MC-16684).
- I10. `.bin` bytes do not change.
- I11. A build without the token refuses the store unread and changes nothing (MC-350).
- I12. The charge of a verdict shadow is at least the heap its tree holds, also after a conversion. The charge of a character without a converted chat is the one of today.
- I13. No content of a pool unit with a valid frame makes a reader throw. A unit that parses has an id and a copy for each item. (Running out of memory through repeated ids is the one exception, see Risks.) The writer writes only items that parse.

**What changing a writer constant costs.** Changing `ALT_SEALING`, the list table or the 64-byte limit makes every converted chat it affects read `dirty` once and be rewritten in full (up to 5.8 MB in the extreme chat). While pages with different constants share a store, fast forward over such a chat parks with `oracle`. No data is lost. `CHUNK_CAP_BYTES` is now frozen: the probe needs it to recognise old units, and changing it would convert every old chat outside MC-16683. Each constant's comment must say this.

**Older releases** (`KNOWN_REQ` read with `git show` for v0.1.3, 5c72b686f = 0.1.4 and 038304591 = 0.1.5: the same eight tokens). The local tag `v0.1.4` is an upstream commit from 2023; do not test against it.

| Object | 0.1.3 to 0.1.5 |
|---|---|
| Store at start | refused from `req` before any unit is read; asks for an update |
| Old page already open | its save stops as replaced; nothing is written |
| `.rtb` | refused as made by a newer version; the current data does not change |
| `.bin` | reads as today |

## Acceptance scenarios

PR 1:

- A1. The app reads V1 to V4 and a store built from the format text, lists it does not know included.
- A2. Every damage case of section 3 opens, loses only what the table says and shows the stated text, at boot and on character load.
- A3. After such a loss, showing the affected answer keeps the chat's current memory.
- A4. With a damaged chat core, kept rerolls open with their full memory (the promise of MC-16682).
- A5. Export with a damaged pool unit, restore, open, second export: each step succeeds.
- A6. Every store encodes to the same bytes as before.
- A15. A pool unit with a non-finite number or a too deeply nested item is damage like any other: the profile starts, the character loads, the person is told, the export leaves the unit out, and an `.rtb` that holds it is refused before anything is written.

PR 2:

- A7. Size cut of at least 75 / 90 / 90 / 90 % in the four measured chats, and in the HypaV2 row the figure of its size. Below that: stop and report; do not lower the bound.
- A8. The actions write only the units section 4 lists.
- A9. Any chat round-trips, malformed and plugin-written ones included.
- A10. A 0.1.5 store opens and keeps its bytes until a kept reroll changes, then converts only that chat. A reply alone never converts it.
- A11. Two pages: take, conflict and keep-both work with old, new and mixed forms.
- A12. An older token list refuses the converted store and its `.rtb`.
- A13. An unconverted extreme chat encodes in today's time or less after one reply.
- A14. In the session that converts a chat, the memory charge covers what the kept copy holds; an extreme-sized character is still refused; an unconverted character is charged as today.

## Required tests

Classes: **reproducer** (fails on the pre-fix base because of the defect), **guard** (passes before and after), **new rule** (no behavior before; its proof is the mutant), **diagnostic**.

**PR 1** has no reproducer: it adds reading of a form that no build writes. New file unless named: `codecChatAltShared.test.ts`.

| Id | Scenario | Class | Checks | Fixture |
|---|---|---|---|---|
| R1 | A1 | new rule | V1+V2 and V3+V4 parse, encode back to their bytes, and assemble to literal expected records, `JSON.stringify` text included | `goldenVectors.ts`, `formatGoldenVectors.test.ts` |
| R2 | A1 | new rule | the validation table, one case per row, accepted rows included. Item rule: `1e999` at the top and inside a nested list, depth 512 accepted, 513 damaged | literal bodies |
| R3 | A1, I1 | new rule | random chats through the builder decode to the plain records; mixed `v: 1` and `v: 2` units, pool first, duplicate items, `__proto__` keys, repeated ids | builder, seeded |
| R4 | I3 | new rule | changing one decoded summary changes no other record, no pool item and no other place in the same list | two records sharing an item; one list with the same id twice |
| R5 | I2 | new rule | an unresolved id throws in strict assembly, and in `assembleChatEntry` as fast forward uses it | builder, pool Ref removed |
| R6 | I4 | new rule | `@ts-expect-error`: a stored record assigned to `AltRecord` and to `JsonValue` (checked by `pnpm check`) | – |
| R7 | A2 boot | new rule | pool unit damaged, missing, its Ref gone; record unit damaged; both; only pool units left. Exact flags, exact chat; the key is absent and other `mem` keys stay. A HypaV2 record with only `chunks` unresolved, and one with only `mainChunks`: the whole key `hypaV2Data` is absent in both | memory backend, `leafFallback.test.ts` |
| R8 | A2 load | new rule | the same cases through `readEntityBytes` and residency; the restore basis is withheld | `residency.test.ts` |
| R9 | A2 text | new rule | each row of the text table; one alert when both kinds occur | `bootText.test.ts`, `src/ts/process/tests/coldRestoreAltDrop.test.ts` |
| R10 | A3 | new rule | a degraded record through `branchState` and `switchTo` leaves the live HypaV3 and HypaV2 memory in place | degraded chat of R7 |
| R11 | A4 | new rule | damaged core: kept rerolls hold their full memory. A live memory that holds the missing item is **not** used for an unresolved id | builder |
| R12 | section 7 | new rule | a store in the new form is changed and saved by this build: today's form, full memory, token kept | builder |
| R13 | A5 | new rule | export omits the pool unit, the restore opens with the flag, the second export succeeds. The asset filter is exact in the first export, also with an overflowed inlay list, and in the second export with usable lists. In the second export with an overflowed inlay list it is "all", with a notice | `rtbRestoreBuild.test.ts`, `rtbReferencedSet.test.ts` |
| R14 | A6 | guard | the encoder still produces the captured today-form units; no tree has the token or a count-0 `alt` Ref | captured before the first edit; all `codecFixtures` profiles |
| R15 | I11 | new rule | the token is `newer` against the eight-token list; `v: 3` is too-new | `checkReqTokens` with an explicit set |
| R16 | A15, I13 | new rule | items `{"x":1e999}`, a list nested 1,001 deep and one nested 20,000 deep, each in its own pool unit with a valid frame, checksum and Ref. Boot through `bootDispatch`: the profile opens, flag `altMemory` "damaged", the records keep their messages, the key is absent. The same through residency. `classifyRtbUnitAlone` answers `damaged`, the `.rtb` verifier refuses the file, the export leaves the unit out. None throws | builder with raw payload text; `bootDispatch.test.ts`, `residency.test.ts`, `rtbUnitAlone.test.ts`, `src/ts/drive/tests/rtb/rtbVerify.test.ts` |
| R17 | I2 | new rule | two different items under one id are unresolved: strict throws, tolerant drops the key. Two equal items resolve | `poolOf` with a stub `idOf` |

**PR 2.** New file unless named: `codecAltSharedWriter.test.ts`. Base for the reproducers: main with PR 1 merged and no writer (the encoder of 02856529b). All reproducers are **DESIGNED, NOT DEMONSTRATED**; the failure must be shown on that base first. They use only exports that exist there. "Heavy chat": grown with the app's `detachTail` as the harness does, live memory about 190 KB.

| Id | Scenario | Class | Pre-fix failure, or what it checks |
|---|---|---|---|
| W1 | A7: type 25 bytes of the heavy chat are at most 15 % of its records sealed in today's form | reproducer | 100 %, because each record holds its memory in full |
| W2 | A8: one reroll writes fewer type 25 bytes than one parked memory | reproducer | the last unit holds the newest record with its whole memory |
| W3 | A8: a record removed from the middle writes at most 4 type 25 units | reproducer | every later unit is rewritten |
| W4 | A7: W1 with HypaV2-shaped memory | reproducer | as W1 |
| W5 | section 6 | new rule | writer output equals V1 and V2 byte for byte; equals the builder for seeded chats |
| W6 | A9, I1, I7 | guard | property test on a **deep-frozen** input: decoded result equals today's; asset and inlay lists equal today's | 
| W7 | A8 | guard | a reply and live edits, deletes and replacements write no type 25 unit |
| W8 | A10, I8 | guard | the 0.1.5 fixture encodes to zero writes in whole, narrowed and sliced paths, for one unit and for several |
| W9 | A10, I5 | new rule | a reply keeps the old form and adds no token; a reroll, a swipe, a branch and a removal of the last record unit each convert that chat only and add the token |
| W10 | I8 | guard | an unconverted chat frames each type 25 unit exactly once per encode (counted through a wrapped `encodeFrame`) |
| W11 | `reuseAll` | new rule | on a miss nothing is recorded, claimed or marked `diverged`, and later units can still take those keys; surplus and length rules; stops pulling at the first difference (`codecReuse.test.ts`) |
| W12 | I6 | new rule | the same records give the same new-form bytes from no previous encoding, from an old-form one and from a new-form one |
| W13 | list rules | new rule | empty, mixed, string and `null` lists, lists under 64 bytes on average and a list with an item nested 513 deep stay in full; user data with `refs`, `pool` or ids is untouched |
| W14 | collision | new rule | two texts forced to one id on an **already converted** chat: today's form, no loss, and a save without the collision converts again |
| W15a | A11 | guard | take, conflict and keep-both with today's form on both sides; no `oracle` park (`ffUnitsChats.test.ts`, `ffMergeOracle.test.ts`) |
| W15b | A11 | new rule | the same with the new form on one side and on both sides |
| W16 | I5 | new rule | audit helper: every tree of these tests that names a count-0 `alt` Ref carries the token; it survives a narrowed save that carries the chat (`codecScoped.test.ts`) |
| W17 | A12 | new rule | the converted manifest and `.rtb` are refused with the eight-token list |
| W18 | I9, A4 | new rule | R7 and R11 on a store the real writer made |
| W19 | I10 | guard | `.bin` bytes of the heavy chat with and without converted storage |
| W20 | restore points | guard | GC keeps the old units a restore point names (`gcMark.test.ts`) |
| W21 | memo | new rule | type 25 units never enter the chunk memo; message chunks still hit it (`codecChunkMemo.test.ts`) |
| W22 | A14, I12 | new rule | the heavy chat with two-byte text, read back with `JSON.parse` so that each record has its own strings, is converted by one reroll and judged clean. `shadowStats().charged` is at least two bytes per unit of its two-byte strings plus one per unit of the others. A second case with lists of 1,536 numbers: at least 24 bytes per number |
| W23 | A14 | new rule | with `verdictLimits.shadowBudget` between the charge over stored bytes and the full charge (the test asserts both sides), the converted character is refused and judged clean at every visit; its twin in today's form is refused too |
| W24 | A14 | guard | a character with kept rerolls in today's form and a list of 5,000 zeros is charged exactly `shadowChargeOf(stored bytes, strings, containers)` |
| W25 | I8 | new rule | a converted, untouched chat after a restart: clean and zero writes in the whole, narrowed and sliced verdicts, for one and for several record and pool units |
| D1 | A7, A13 | diagnostic | the harness, below |

W22 to W24 go into the new `verdictShadowShared.test.ts`. They cannot be reproducers: before PR 2 no converted chat exists. Their proof is N16 to N18, which restore the defect.

**D1.** The `copies` form goes through the real encoder, so its row becomes the new form. Compare it with the recorded `copies` row of `Agents/stages/2961/measure.json`. First assert that the `none` row equals the recorded one; that proves the chats are the same. Assert the bounds of A7. Add the actions live edit, live replacement, middle removal and first conversion, and a HypaV2 row with its own today-form baseline. Report:

- encode time after a reply for an unconverted and a converted extreme chat, before and after;
- the time to compute the pool ids of each chat. If the heavy chat takes over about 10 ms, share the ids between the check and the assembly;
- chunk memo hits for messages;
- the bytes of the first conversion. A value well above 1 MB (heavy) or 6 MB (extreme) goes back to the maintainer (MC-16683);
- the longest slot of the idle check for one character with several converted heavy chats, and the longest single stretch inside it;
- the time of one put-back check for a converted character just under 1 MiB stored.

**Existing tests that need an edit (PR 1):**

- `codecChatAlt.test.ts:345`: `v: 2` without `refs` or `pool` becomes damaged; the too-new case moves to `v: 3`.
- `codecChatAlt.test.ts:347`: reads `value.recs[0].extra` of a parse result, which is now the union, so it needs narrowing to `v: 1`.
- Not 335 and 357: they build a `ChatAltUnit`, which keeps its shape. (Type reasoning, not compiled. If `pnpm check` disagrees, only their types may change, not what they check.)
- `assistantsKind.test.ts:87`, `memoryKind.test.ts:94`, `slashCommandsKind.test.ts:79`: they pin the token list.

**PR 2: none expected.** `codecChatAlt.test.ts:351` passes because `SplitChat.alt` keeps its type.

**Must pass unedited in both** (besides PR CI):

- Codec: `chunkAnchored`, `chunkResplitCommit`, `codecChat`, `codecMessageJson`, `codecScoped`, `codecReuse*`, `codecStability`, `codecRoundTrip`, `codecSameChatFields`, `codecNarrowedReadHelpers`, `codecChunkMemo*`, `codecManifest`, `conversationCodec`.
- Store: `verdictShadow` (run at this HEAD: 71 of 71 pass), `verdict`, `verdictTick`, `verdictYield`, `contentVerdict`, `saveEncoder*` (with `saveEncoderSlicedVerdict`), `previousOfTree`, `residency*`, `leafFallback`, `treeBytes`, `bootDispatch`, `gcMark`, `recoveryPick`, `restorePoints`, `ffUnits*`, `ffConflictMulti`, `ffMergeOracle`, `importTree`.
- `.rtb`: `rtbClosureVerify`, `rtbExportClosure`, `rtbRestoreBuild*`, `rtbReferencedSet`, `rtbUnit*`, and `src/ts/drive/tests/rtb/`.
- Elsewhere: `src/ts/process/tests/replyMarks.svelte.test.ts`, `src/ts/drive/sync/tests/`, `localeParity.test.ts`.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| **PR 1** | | |
| M1 | Resolved items are not copied | R4 |
| M2 | An unresolved id is skipped instead of thrown | R5 |
| M3 | Tolerant mode keeps a shortened or an empty list (one each) | R7 |
| M4 | Tolerant mode writes `null` instead of removing the key | R10 |
| M5 | Tolerant mode drops the whole record, or all of `mem` | R7 |
| M6 | The fallback also skips the record unit an `altMemory` flag names | R7, Ref-gone case |
| M7 | `checkAltMemory` is missing in the boot read | R7 |
| M8 | `checkAltMemory` is missing in `readEntityBytes`, or `altMemory` is not counted in `droppedAlt` (one each) | R8 |
| M9 | `leavesOf` ignores the count | R7, R9 |
| M10 | `referencedSet` always raises `alt` | R13, first export with an overflowed inlay list (filter widens to all) |
| M11 | Assembly returns stored records unresolved | R1, R3 |
| M12 | An unresolved id falls back to the live memory | R11 |
| M13 | One mutant each: `refs` length, placeholder, id pattern, `v: 1` with `refs`, both keys present | R2 |
| M14 | The reader accepts only the three known lists, or only object items | R1 (V3, V4) |
| M15 | The boot text shows one line when both kinds occur | R9 |
| M16 | Pool units alone give `alt: []` | R7 |
| M17 | The item rule does not check for finite numbers | R16 (`1e999`), R2 |
| M18 | The item rule has no depth limit; its limit is 2,000 (one each) | R16 (20,000 and 1,001 deep), R2 |
| M19 | The item rule looks only at the top level of an item | R2 (nested `1e999`) |
| M20 | The item rule is recursive | R16 (20,000 deep) |
| M21 | One copy per id and record instead of per occurrence | R4 |
| M22 | The last of two different items with one id wins | R17 |
| M23 | A second, resolved list puts the dropped store key back | R7 (HypaV2, both cases) |
| M24 | A store value in `refs` that is no object is accepted | R2 |
| **PR 2** | | |
| N1 | An item the live memory holds is left out of the pool | W5, W18 |
| N2 | New units use position-only `put` | W3 |
| N3 | New units use today's greedy sealing | W3 |
| N4 | The probe is removed (always the new form) | W8, W9 |
| N5 | The probe override is missing in `ReuseOnlyEncoder`, in `CollectingEncoder` (one each) | W8, W15a |
| N6 | The probe ignores a surplus previous unit | W9, last record unit removed |
| N7 | The probe records units before it knows the outcome | W11 |
| N8 | The probe compares and then puts again | W10 |
| N9 | The token is not written; not set for a carried chat; written for a today-form chat (one each) | W9, W16 |
| N10 | The replaced key is deleted instead of set to `null` | W5, W6 |
| N11 | Placeholders are written into the input | W6 |
| N12 | The collision check is removed | W14 |
| N13 | An empty, mixed or short-item list, or one with an invalid item, is shared (one each) | W13 |
| N14 | The pool order or the form depends on the previous encoding | W12, W25 |
| N15 | Type 25 goes through the chunk memo | W21 |
| N16 | The charge uses stored bytes alone (the defect of F1) | W22, W23 |
| N17 | Numbers are not counted | W22, second case |
| N18 | The new count is used for every character | W24 |
| N19 | Only the first chat of a character is asked for a count-0 Ref | W22 with the converted chat in second place |

If N9's "carried" mutant survives because `carryManifest` already keeps the token, use a previous manifest without the token as the fixture. If that state cannot be reached, report the mutant as equivalent.

## Risks and trade-offs

- **One damaged pool unit takes the saved memory of every kept reroll that uses it, up to all of the chat's.** Today one damaged unit takes at most its own records. Accepted in MC-16684; the PR body must say it in these words. Reopen trigger: the damage costs anything beyond that memory.
- **After a tolerant load, the next save of that chat makes the loss permanent** outside restore points. Same rule as today for damaged alternatives.
- **Showing an answer that lost its memory** keeps the chat's current memory, minus summaries of the departing messages. That is the existing rule for a record without the key.
- **The format cannot be taken back.** The defences are the reader first, hand-made vectors, strict reads, the check at every open, and the tested way back to today's form (W14).
- **Save time.** The model's encode step gives about 0.4 to 0.6 s for the extreme chat, not 0.07 s (stated in MC-16684). No phone was measured.
- **Known limitation: idle check and put-back** plan by stored size (section 4). A converted character may be checked in fewer, longer steps than today. No verdict and no stored byte changes. D1 measures it.
- **Known limitation: expansion.** A small hand-made unit that repeats one id can fill the memory (the review: 38 KB became 252 MiB). The app never writes one; real chats expand about 11 to 17 times.
- **Known limitation: repeated notice.** After an `.rtb` without its pool unit is restored, the start notice returns until that chat is saved. The chat reads as changed, so the idle check should save it soon (read, not run). One line in the PR body.
- **A pool unit is refused as a whole.** One invalid item takes up to 131 KB of valid items with it. Accepted, because the app cannot write such an item.
- **Restore points** keep the old large units until they roll out, so disk use falls only after that.
- **A chat without an id** is stored under its position. If its position changes, its units are written again anyway, and then in the new form.
- **Release notes** must say that older versions cannot open the data after the update (MC-16681).

**Rejected:**

- A table inside each unit: one reroll writes 0.57 to 1.4 MB at the unit sizes that reach 94 %, and it is outside MC-16682.
- Sharing with the live memory: MC-16682.
- Positions, or ids stored in the pool: an omitted pool unit would then resolve to a wrong memory.
- Three fixed list letters in the format: the next list would need another token.
- Ids as a JSON list: same behavior, 0.2 points less in every chat but the smallest one's 0.3.
- Catching the throw in `poolOf` or `checkAltMemory` instead of the item rule: the copy in assembly would still throw, and the `.rtb` check, which sees units alone, would accept the file.
- A sum over distinct strings for the charge: equal strings with separate storage look the same as one shared string, so it would again be too low.
- Always writing the new form: every untouched chat would read `dirty`, and fast forward would park.

## Finding dispositions

Gate 1 round 1: the table at the top. No finding was rebutted in full; one item of E3 was corrected with source. The review's ruling on the one-time conversion write (accepted, MC-16683) stands and is in D1.

Senior challenge (`advisor1.md`), unchanged from r2:

| Point | Disposition |
|---|---|
| Content ids computed by the reader; collision fallback | ADDRESSED, sections 1 and 4 |
| Drop the live lookup; inverted mutant; damaged-core scenario | ADDRESSED: M12, N1, A4, R11, W18 |
| Generic reference target | ADDRESSED, section 1; also any JSON value as an item |
| HypaV2 covered, with evidence | ADDRESSED: W4, a D1 row, model row 78.3 to 95.4 % |
| Atomic probe, length before digest, two overrides | ADDRESSED, section 4; W10, W11, N5, N7, N8 |
| `v: 2` and the token; count-0 audit | ADDRESSED: W16 |
| "Already converted" answer from the previous entry (insight 1, third use) | REBUTTED as unneeded. The sink's units hold three-element Refs without the count (`codec/reuse.ts:354`, `:369`), and the lazy probe stops at the first unit |
| Anchored sealing and content reuse; memo decision | ADDRESSED: memo bypassed, reason in section 4; N2, N3, N15 |
| Smaller chat-level check, same resolver | ADDRESSED, sections 2 and 3 |
| Narrow tolerant mode | ADDRESSED, section 3 |
| `referencedSet` rule dropped, shared helper | ADDRESSED; M10 |
| Gap 1, `null` in the degraded record | ADDRESSED: M4, R10 |
| Gap 2, wrong text | ADDRESSED by the count rule; M9, M15 |
| Gap 3, entity load | ADDRESSED: M8, R8 |
| Gap 4, unresolved record reaches the app | ADDRESSED: I4, R6, M11 |
| Gap 5, writing into the input | ADDRESSED: I7, W6, N11 |
| Gap 6, probe cost | ADDRESSED: A13, W10, D1 |
| Gap 7, acceptance numbers | ADDRESSED: A7, section 5 |
| Purity with its cost | ADDRESSED: I6 and the paragraph after I13 |
| Two PRs; hand-built vectors; T12 on a converted chat | ADDRESSED: section 6, W14 |
| DO NOT list | ADDRESSED; nothing on it is planned |

r1 also missed `slashCommandsKind.test.ts` among the tests that pin the token list, and the wording of `rtbExportUnitsLeftOut`.

## Premises

The last five rows were opened for r3. Of the others I read again the first two, the boot row and the `referencedSet` row; the rest were opened for r2 and are INHERITED here (the reviewer also checked most of them).

| Premise | State |
|---|---|
| `assembleChat` is the only reader of record content | REOPENED: search for `.recs`, 6 uses outside tests, 5 of them lengths |
| Every read checks the count, and 0 is legal | REOPENED, holds, also in `rtb/unitCheck.ts:120-124` and `rtb/closureVerify.ts:89-92` |
| `null` erases the live memory, an absent key keeps it | REOPENED in `chatTree.ts`, holds |
| The boot turns a strict throw into a stopped profile | REOPENED, holds |
| A failed assembly in `referencedSet` does not stop an export | REOPENED, holds |
| The verdicts and the oracle go through `chatUnitsOf` | REOPENED in source, not executed |
| Released token lists; no codec or format change since 0.1.5 | REOPENED with `git show` and `git diff --stat` |
| No path of PR 1 writes something because of `KNOWN_REQ` | REOPENED: its four uses only check tokens |
| Baselines | REOPENED in `measure.json` |
| The sync folder and the Node server need no change | Sync signature reopened (`syncDiff.ts:145`: Refs only); the rest INHERITED from r1 |
| Files that #2939 and #2586 edit | REOPENED with `git diff --name-only`: #2939 edits the language files, `split.ts`, `scoped.ts`, `saveEncoder.ts`; #2586 edits no file under `store2/` outside `src/ts/drive/sync/**` |
| F1: the charge uses stored Ref lengths, `alt` included | REOPENED (`codec/scoped.ts:1478`, `saveEncoder.ts:965`), holds. The gap is EXECUTED as a heap measurement, not as a failing test |
| F2: a throw outside `CodecAssembleError` and `CommitKeyRecheckError` leaves the boot unhandled | REOPENED (`bootDispatch.ts:311-315`, `:355-361`), holds; read, not run. That the item functions throw is EXECUTED on the real source |
| Type 25 bodies are parsed only through `checkUnit` | REOPENED: every caller of `readUnit` and `checkUnit` outside tests |
| `ChatAltUnit` can keep its shape | Type reasoning, not compiled |

**Executed for r3:** `r3-hostile.mjs` (real `canonicalJson` and `toPlainJson`, types stripped), `r3-charge.cjs` (heap, charge and walk time), `verdictShadow.test.ts` through `lightrun.mjs` (exit 0, 71 passed), the `git diff` checks. **Executed earlier:** the size model and the vectors (r2); the vectors again by the reviewer in Python. V1 to V4 are unchanged. **Everything else is reading.**

Limits: sizes and writes come from a model, not from the real codec. The charge table uses those model sizes as stored bytes. Heap was measured in desktop Node, not in the Android WebView. The HypaV2 row assumes three paragraphs per summary. No build and no type check was run. No repository file was changed.

## Maintainer questions

None. MC-16680 to MC-16684 settle every product choice in this plan. The question of whether to start PR 2 after PR 1 merges is the standing one of MC-3621 and MC-3622.

## Open items

1. Gate 1 should confirm the two costs above today's in section 5.
2. The implementer of PR 1 captures the today-form fixture (R14) before the first edit.
3. PR 1's stage handoff must tell PR 2 not to edit the vectors or the builder.
4. PR 2 starts from main after #2939, which also edits `saveEncoder.ts`. Its implementer re-reads `admitShadow` and `weighPlain` there first.
5. Scratch files, all in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/rerollmem/`: from r2 `r2-model.cjs`, `r2-model.log`, `r2-model.json`, `r2-vectors.cjs`, `r2-vectors.log`; from r3 `r3-hostile.mjs`, `r3-hostile.log`, `r3-real.mjs`, `r3-normalize.mjs`, `r3-canonicalJson.mjs`, `r3-charge.cjs`, `r3-charge.log`, `r3-charge-11.log` (a first try with 11 units per number, too low), `r3-verdictShadow.log`, `r3-search1.txt`, `r3-build.py`.
