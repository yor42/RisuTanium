STATUS: PLAN READY

# #1664 plan, round 3: piece-wise delivery of large host-to-plugin results (designer, 2026-12-12)

This plan is complete as written. Sections that cite r1 §n are unchanged from `PLAN-r1.md` in this folder. The round-2 change log is kept in `PLAN-r2.md`, which is byte-identical to the round-2 `PLAN.md`. Base `b90a6cef1`, worktree `claude/1664`. The worktree is clean apart from the untracked `Agents/mc/1664.md` and `Agents/stages/1664/`.

## Change log (round 3)

Gate 1 round 2 (`gate1-r2.md`, [REJECT]). This is the second substantive rejection in a row, so before patching I asked whether S1 is a gap in the ownership model rather than one missing check.

**Class check.** I listed every way one object can be reached twice inside one `planContainer` call, and across the two split levels:

| # | how it is reached twice | r2 rule that catches it | outcome under r2 |
|---|---|---|---|
| a | one element at two indices of one slot (S1) | none | **gap** |
| b | one element in two slots of the same container | none | **gap**: same mechanism as (a) |
| c | an element that is the container or its own slot array | walk reaches a slot array with a foreign owner | caught only by accident of walk order |
| d | an element that is also inside a layout value | walk rule, but only if the layout is walked after the element is registered | depends on key order |
| e | a slot array under two keys, or inside a layout value, and **empty** | "reaching it again refuses", but no registration check is stated | **gap**: the shell writes a fresh `[]` per key, so identity is lost |
| f | a non-empty slot array under two keys | caught by the element check in (a), once it exists | |
| g | an object in an opened item that is also outside that item | outer walk: foreign owner | closed |
| h | an object inside an opened item reached from two units of that item | the inner plan applies the same rules with a fresh map | closed once (a) to (e) are closed at every level |

Root cause: r2 states "refuse on a second reach" for walks and for slot arrays, but not as one rule for every **registration**. `planWrite` does have that rule: `owners.has(...)` before every `owners.set` on slot arrays (`factory.ts:549`), top-level objects (`:563`) and elements (`:587`).

Fix: one ownership rule for every level (§1 step 2, **O1**), plus one sentence on the inner map (§1 step 3). These close (a) to (e) whatever the key order, and (g) and (h) follow from them. The mechanism is unchanged.

- **S1 ADDRESSED.**
  - O1 says that registering any object already in the owner map refuses the plan. This covers the container, slot arrays and slot elements. Instance (e) is new and comes from the class check.
  - New tests:
    - T3d-a is the reported case: `message[10] = message[4]`.
    - T3d-b is case (b): the same message in `message` and in `localLore` of the opened chat.
    - T3d-c is case (e): one empty array under two root keys.
  - New mutants:
    - M28: element registered without the check. Killed by T3d-a and T3d-b.
    - M28b: duplicates checked only within the same slot. Killed by T3d-b.
    - M28c: slot array registered without the check. Killed by T3d-c.
- **E1 ADDRESSED.**
  - M20 is now killed by T1s and by the host assertion of T3i.
  - M21 moves to the equivalent list. T3c stays as a guard and no longer claims a kill.
  - T8f is split in two. T8f-a has a missing step and is a guard. T8f-b has an inherited step, `Object.prototype.__risuT8f = []` in the guest realm with slot path `['__risuT8f']`, and kills M27.
  - T3b is split in two. T3b-0 shares with the first item the root plan registers, which kills M2b. T3b-3 shares with `characters[3]`.
  - M4 is now killed by T6 only. T25 stays a guard.
- **E2 ADDRESSED.**
  - `shellSize` equals `estimatePayloadBytes` of the shell as posted. Each emptied slot counts as its key length plus 16.
  - T1, T1s, T20, T21 and T22 assert `estimatePayloadBytes(items, Inf) <= RESULT_PIECE + 16` or `items.length === 1`. The 16 is the overhead of the `items` array itself, which grouping does not count.
  - The summary wording now says "one item, or the shell of one opened item".
- **E3 ADDRESSED.**
  - The guest appends with `{value, writable: true, enumerable: true, configurable: true}`, as `chunkEnd` does.
  - T2 compares the property descriptor of one split slot element with the single path's.
  - New M29: a value-only descriptor. Killed by T2.
- **E4 ADDRESSED.**
  - T2s and T2c assert the slot paths in BEGIN.
  - The F-skew+ shared objects stay inside one message, or inside the opened character's shell.
  - The own `__proto__` key is inserted with `Object.defineProperty`, copying the descriptor from the `JSON.parse` result. A precondition then asserts it is own and that the prototype is unchanged.
- **E5 ADDRESSED.** PIECE and END for a reqId that is no longer in `pendingRequests` drop the transfer without throwing (Stage B).
- **E6 NOT APPLIED, put in Open items as an orchestrator scope choice.** The plan keeps the archived branch unmarked, as the reviewer accepts. The alternative and its exact test delta are written out so that it can be adopted without another plan round.

No finding is REBUTTED. No rewrite alternative: Gate 1 "Simpler path" found none, and the class check shows a rule gap, not a structural cause.

## Summary
- The host still makes one synchronous private copy (MC-11271). One iterative ownership-and-size walk decides whether the result can be split.
- A split result travels as follows, with one `pluginWriteYield` turn between posts:
  - `RESULT_BEGIN`: the root shell and the slot table;
  - `RESULT_PIECE`s: each is one slice of one slot, holding at most 1 MiB of items in estimate units, or else one item or the shell of one opened item;
  - `RESULT_END`.
- One ownership rule (O1) applies at every level: each object has one owner, and a second registration of any object, or a walk visit to an object with a foreign owner, refuses that level.
- An oversize plain-object item (over 1 MiB) is planned again as a container, down to two levels below the root. Its shell travels in its parent's piece, and its arrays become slots addressed by path. Character → chat → message is reached without schema names.
- The guest checks the order, the slot paths and the counts. It then resolves through the same `deserializeResult(reconstructStreamsFromPorts(...))` call as RESPONSE.
- Split candidates are private-copy results only:
  - `getDatabase`, through its plain mark;
  - the newly marked `getChar`/`getCharacter`;
  - `getCharacterFromIndex`, live branch;
  - `getChatFromIndex`.

  Every other result is posted byte for byte as today.
- No open product questions. One orchestrator scope choice (E6) is in Open items.

## Requirements and scope
- MC-11270, MC-11271, MC-11272, MC-175, MC-349 and MC-7895 apply as in r1 "Requirements".
- MC-11273: the per-character and per-chat getters split too. Each is marked only with a source-cited copy proof (§Premises), and each has its own tests.
- Out of scope:
  - plugin-to-host `CHUNK_*`;
  - the copy itself;
  - `getLightCharacters`: array root, built entries, not one unit;
  - `getCurrentLorebookEntries`: array root, outside MC-11273;
  - `getArgument`/`getArg`/`_getPluginStorage`: they can alias live state;
  - the archived branch of `getCharacterFromIndex`, unless the orchestrator adopts the E6 option (Open items).

## 1 Approach and stages

**Stage A, host (`factory.ts`, `SandboxHost`).**
1. **Gate.** In `handleCall`, test `isPrivateCopy(result)` on the raw result next to `isPlainResult`, and hoist the outcome. The existing `finally` stays where it is, and `endInFlight()` does not move. After it, a split is attempted only when all of these hold:
   - there is no `response.error`;
   - the result is a private copy;
   - `transferables.length === 0`. For a plain result, `transferables` is the stream ports. For a private-only result, it is the result of today's `collectTransferables`;
   - the prototype of `response.result` is `Object.prototype` or null.

   Otherwise, or when the plan is null, today's single post runs unchanged.
2. **`planContainer(container, level)`** is one iterative walk with its own owner map.
   - **O1, the ownership rule, for every level.** Within one `planContainer` call each object has exactly one owner, fixed when the object is first registered or first visited by a walk.
     - Registering an object that is already in the owner map refuses the plan. This applies to the container, to a slot array and to a slot element alike, as in `planWrite`.
     - A walk visit to an object held by a different owner refuses the plan.
     - Only a walk revisit by the same owner counts 0.

     This holds in any key order, and it covers:
     - one element at two indices of one slot;
     - one element in two slots;
     - an element that is the container, a slot array, or part of a layout value;
     - a slot array, empty or not, reached under two keys or from a layout value.
   - The container is registered first, under an owner that is never walked.
   - For each own key, in `Object.keys` order:
     - A value that is an array must pass the F1 checks. It is registered under its own slot owner (O1). Each element that is an object is registered under its own item owner (O1), and its size is recorded.
     - Every other value is walked under one layout owner.
   - Walk rules:
     - primitives are accepted, except symbols and functions;
     - plain objects (prototype `Object.prototype` or null), plain arrays, Date and RegExp are accepted. Nested arrays have only their indices iterated, as in `estimateWalk`;
     - every object is registered before it is sized, Date and RegExp included;
     - anything else refuses: Map, Set, typed arrays, class instances, EventTarget.
   - Sizes are in `estimatePayloadBytes` units.
   - The walk returns `{ shellSize, slots, refusal }`. Any exception is the refusal `error`. `shellSize` is `estimatePayloadBytes` of the shell as it will be posted: 16, plus each layout key's length and value size, plus key length + 16 for every slot key, because each slot travels as `[]` in the shell.
3. **Opening.** An element of a slot opens when all of these hold:
   - it is a plain object, not an array;
   - its size is over `RESULT_PIECE`;
   - `level < RESULT_MAX_DEPTH` (2);
   - `planContainer(item, level+1)`, run with a fresh owner map, returns a plan with at least one non-empty slot.

   Why a fresh map is enough: the inner plan is used only after its container's own walk has completed without refusal. By O1 that walk shows that every object in the item's subtree has the item's owner, so nothing outside the item reaches it. Inside the item, O1 applies again.
   - An opened item contributes its `shellSize` to its parent group.
   - A refused inner plan leaves the item whole and never cancels the outer plan. The count goes to `resultInnerRefused`.
   - Cost: oversize subtrees are walked again, at most `RESULT_MAX_DEPTH + 1` times in total.
4. **Root decision.**
   - The root plan must be non-null.
   - The total estimate must be at least `RESULT_MIN_ESTIMATE` (2 MiB).
   - All levels together must give at least 2 pieces.
   - Grouping is greedy per slot. The sum of item sizes in a group is at most `RESULT_PIECE` (1 MiB), with opened items counted by `shellSize`. A single item over the cap goes alone, and a piece never spans two slots.
   - Pieces are ordered depth first: a parent group, then the groups of the items it opened, then the next parent group. A shell therefore always arrives before any piece that fills it.
   - Slots with no items are not declared. They travel as `[]` in their shell, and their ownership is still registered (O1).
5. **Shells and posting (`sendResultPieces`).**
   - A shell is a fresh object. Its own keys are copied in order with `Object.defineProperty`, which keeps an own `__proto__` key, and its slot keys are set to a fresh `[]`.
   - BEGIN is `{type:'RESULT_BEGIN', reqId, pieces, root: rootShell, slots: [{path, count}]}`. `path` holds own keys (strings) and indices (numbers), counted from the root.
   - Before each piece the pump does `await pluginWriteYield()`, checks `cancelled`, and posts `{type:'RESULT_PIECE', reqId, seq, slot, items}`. `items` is `slice(from, to)`, with the shells of opened items put in their places, and it is built at post time. After the post, the group entry is set to null.
   - One more yield, then `{type:'RESULT_END', reqId}`.
   - Cancellation, post failure and the error RESPONSE text are as in r1 §1 step 4 and r1 §3.
   - The pump drops `response.result` once planning is done.
6. **Mark (`pluginCopy.svelte.ts`).**
   - New `markPrivateCopy(value)`, which adds the value only if it is an object.
   - New `isPrivateCopy(value)`, which is `privateCopies.has(v) || plainResults.has(v)`.
   - The comment states the producer contract:
     - a fresh copy that no one else holds or mutates after it is returned;
     - data properties only;
     - arrays without extra keys;
     - no live plain objects. Live leftovers must be non-plain, so that the walk refuses them.
   - `markPlainResult`'s comment gains "implies a private copy".
7. **Getter marks (`v3.svelte.ts`).**
   - `getGatedChar` returns `current ? markPrivateCopy(withoutAlt(current)) : current`.
   - The live branch of `getCharacterFromIndex` becomes `markPrivateCopy(withoutAlt($state.snapshot(stored)))`.
   - `snapshotChat` marks what it returns, which covers both branches of `getChatFromIndex`.
   - The archived branch of `getCharacterFromIndex` is not touched (E6 option in Open items).

**Stage B, guest (`GUEST_BRIDGE_SCRIPT`).** These helpers are bound at start-up, next to `clone`: `defineProp = Object.defineProperty`, `ownDesc = Object.getOwnPropertyDescriptor` and `isArr = Array.isArray`. Integer checks use `typeof`, `%` and a range, never a global looked up at message time.
- **`RESULT_BEGIN`.** The guest ignores it unless the reqId is pending. Otherwise it rejects as malformed unless all of these hold:
  - no transfer is open for the reqId;
  - `pieces` is an integer of at least 1;
  - `root` is a non-array object;
  - `slots` is an array of `{path, count}` with at most `pieces` entries. Each `path` is a non-empty array of strings or integers of at least 0. Each `count` is an integer of at least 1.

  It then opens `{root, slots, arrays: [], pieces, nextSeq: 0}`.
- **`RESULT_PIECE`** requires an open transfer.
  - Checks: `seq === nextSeq` and `seq < pieces`; `slot` is a valid index; `items` passes `isArr`.
  - The slot array is resolved and cached on its first piece:
    - every step must be an own data property (`ownDesc`, and `'value' in d`);
    - an index step requires an array;
    - the result must be an array of length 0.
  - The current length plus the item count must not exceed `count`.
  - Items are appended with `defineProp(arr, length + i, {value, writable: true, enumerable: true, configurable: true})`, which is the same descriptor an index gets from a clone.
- **`RESULT_END`** requires an open transfer.
  - It requires `nextSeq === pieces`, and every slot resolved with `length === count`.
  - It then runs `req.resolve(deserializeResult(reconstructStreamsFromPorts(root, [])))` inside the same try/catch as RESPONSE, and deletes both entries.
- **Request no longer pending.** PIECE and END for a reqId that is no longer in `pendingRequests` drop the transfer without throwing, so no transfer outlives its request.
- **Malformed input.** Any failed check rejects that one request with `Error('Malformed result transfer')` and drops the transfer. The RESPONSE branch deletes any open transfer for its reqId first (r1 §1 step 6).

**Stage C:** tests (§5), then the comment in `pluginWriteTurns.ts`, then the device row (§6).

## 2 Invariants and compatibility
- **I1, same data.**
  - Everything outside the slot contents travels in clones of exactly the same objects as on the one-message path.
  - Shells differ from the original containers only by having empty slots. They keep their keys, their key order and any own `__proto__`.
  - Slot contents are slices of dense, plain arrays, put back in order, with the clone's property descriptor.
  - By O1, each object belongs to exactly one clone unit at each level. The inner map is sound because a completed outer walk confines the item's subtree to the item.
  - So sharing within a unit is kept, and any second reach across units forces that level to stay whole. At the root, that means a single RESPONSE. Inside an item, it means an unopened item.
  - The guest resolves through the same two functions as RESPONSE. Root key order is kept as in r1 I1.
- **I2, one snapshot.** Only producers that hold to the §1 step 6 contract are marked: one copy, never touched again. The walk refuses every non-plain leftover the copiers can return. Soundness comes from the producer contract plus the walk.
- **I3, fallback.** Every doubt gives today's single RESPONSE: unmarked, transferables, ports, non-plain, holey, sharing or a second reach, an exception, small size, fewer than 2 pieces. A private-only result that is refused takes today's unmarked path, transfer walk included.
- **I4, I5 and wire compatibility** are as r1 §2. Host and guest come from one build (advisor point 1). The host never reads `RESULT_*`.

## 3 Failure paths
Unchanged from r1 §3, with these exceptions:
- **Memory (F8).**
  - Today the private copy dies at the single post.
  - With pieces, each split transfer keeps its copy alive until END, minus the pieces already posted, whose references are dropped.
  - N concurrent large calls hold N copies, where today about N serialized messages wait in the frame's queue. The magnitudes are comparable but not the same. The device row (§6) measures it.
- **Guest path failure.**
  - If a slot path does not resolve, the request rejects as malformed: the shell is missing, the step is inherited or not a data property, or the target is not an empty array.
  - That can happen only through a host bug or a frame forging messages to itself.
  - A transfer whose request is gone is dropped silently (Stage B).

## 4 MEASURE, choke point and the I1 cap
- The choke point and the I1 cap are as in r1 §4. `endInFlight` stays before delivery (T14).
- **MEASURE ('bridge' record)**, for private-copy results only:
  - always: `resultPlanMs` and `resultSplit` (boolean);
  - when refused: `resultRefusal` ∈ `transfer | small | onePiece | shape | shared | error`. A second reach under O1 counts as `shared`;
  - when split: `resultPieces`, `resultSlots`, `resultOpened`, `resultInnerRefused` and `postMessageMaxMs`. `postMessageMs` is the sum of time spent in post calls. `finish()` runs after END, with `resultCancelled` or `postFailed` where it applies.

  Records for unmarked results keep exactly today's fields.

## 5 Required tests
Every R is DESIGNED, NOT DEMONSTRATED. On base `b90a6cef1` an R fails on an assertion, because a single RESPONSE carries the result.
- Imports in `factory.*` tests use only names that exist on the base.
- Plain marks go through `markPlainResult`, so on the base both paths are one message and the G rows pass.
- The getter suite imports no new names.
- G* means a new-rule guard. It fails on the base only because the protocol is absent, and it is **not** claimed as a reproducer.
- Piece bound, used wherever a row says "within the cap": every PIECE has `estimatePayloadBytes(items, Inf) <= RESULT_PIECE + 16` or `items.length === 1`.

Fixtures (MC-329, built like the real producer):
- **F** (r1 §5): the uniform #1660 shape, about 3 to 4 MiB. Characters are made with `copyCharactersWithoutAlt` and the other keys with `structuredClone`.
- **F-skew:** the same, except that character 7 holds one chat of 6,000 messages × 600 characters (about 3.6 MiB). The other characters are smaller, so the total is about 5 MiB.
- **F+ / F-skew+:** edge values are inserted after the copy and before the mark (F4):
  - a hole and `undefined` in a nested array;
  - `-0`, NaN, `1n`, a Date, a RegExp and a null-prototype object;
  - an object shared inside one unit;
  - top-level `"2"`/`"10"` keys, and `u: undefined`.
- **F-skew+ placement (E4):**
  - The edge values go into the opened character's shell and into messages of the opened chat.
  - Each shared object stays inside one unit: two keys of message 0 of the opened chat, and two layout keys of the opened character.
  - The opened character gets an own `__proto__` key, inserted as `Object.defineProperty(c, '__proto__', Object.getOwnPropertyDescriptor(JSON.parse('{"__proto__":{"x":1}}'), '__proto__'))`.
  - A precondition asserts `Object.hasOwn(c, '__proto__')` and `Object.getPrototypeOf(c) === Object.prototype`.
- **Aliasing fixtures (T3d):** the alias is made in the copy after copying and before the mark, as F4 does. A precondition asserts that the alias holds in the marked value.

Rig:
- Host: the cloning spy from `factory.chunk.test.ts`.
- Guest: `startGuest`, plus a host rig relaying `realStructuredClone(msg)` (`factory.bridge.test.ts`).
- The yield hook is `setPluginWriteYieldForTest`.

| id | scenario | class | pre-fix base and expected failure | fixture and assertion (file) |
|---|---|---|---|---|
| T1 | A uniform large marked result goes out as BEGIN, PIECEs and END | **R** | b90a6cef1: one RESPONSE, so `posts[0].type === 'RESULT_BEGIN'` fails | F. Every PIECE is within the cap; there is no RESPONSE for the reqId (`factory.result.test.ts`) |
| T1s | The skewed result opens character → chat, and no piece goes over the cap | **R** | b90a6cef1: one RESPONSE, so the BEGIN assertion fails | F-skew. Every PIECE is within the cap; the slot table contains `['characters',7,'chats',0,'message']` (`factory.result.test.ts`) |
| T1d | The depth limit: a level-3 item with an oversize array travels whole | G* | base: no BEGIN | F-skew, where one message of the big chat holds a 1.5 MiB array of short strings. No slot path is longer than 5 steps; that message is the only item of its piece |
| T2 | A uniform split equals the single path | G (passes before and after) | none | F+. Checks: `split toStrictEqual single` and `toStrictEqual(realStructuredClone(src))`; key order; the `1 in`, `-0` and `'u' in` checks; identity inside a unit. **E3:** `Object.getOwnPropertyDescriptor(splitSlot, 0)` equals the single path's descriptor for the same element (`factory.bridge.test.ts`) |
| T2s | A skewed split, with an opened character and chat, equals the single path | G | none | F-skew+, with the same oracles. The own `__proto__` is kept on the opened character. **E4:** the BEGIN slot table contains `['characters',7,'chats']` and `['characters',7,'chats',0,'message']` |
| T2c | Single-unit shapes: a character root whose big chat opens, and a chat root | G | none | The F-skew character and its chat, each as a root (`structuredClone`, then the edge values, then `markPlainResult`). **E4:** the character root's slot table contains `['chats']` and `['chats',0,'message']`; the chat root's contains `['message']` |
| T2b | A top-level `STREAM_PORT`-shaped value rejects identically | G | none | as r1 |
| T2v-a / T2v-b | Top-level `sparse:[1,,3]` with `.x=1`; separately, `extra:[1,2,3]` with `.y=2` | G | none | F plus the one array. Host: one RESPONSE. Guest: `1 in sparse === false`, `sparse.x === 1`, `extra.y === 2` |
| T3, T3-date | Sharing between two characters; one Date in two characters | G | none | Host: one RESPONSE, no RESULT_*. Guest: identity kept |
| T3b-0 / T3b-3 | A top-level non-array object shares an object with the first item the root plan registers (T3b-0), or with `characters[3]` (T3b-3) | G | none | F. T3b-0 uses the first object element of the first array-valued own key in `Object.keys` order, and asserts that precondition. Host: one RESPONSE. Guest: identity kept |
| T3d-a | **S1:** one message at two indices of the opened chat: the chat stays one item, and the character still opens | G* | base: no BEGIN | F-skew with `message[10] = message[4]` in chat 0 of character 7. Host: BEGIN is present; the slot table contains `['characters',7,'chats']` and not `['characters',7,'chats',0,'message']`; one PIECE's only item is that chat. Guest: `m[4] === m[10]`; `split toStrictEqual single` (both files) |
| T3d-b | One message in two slots of the opened chat (`localLore[0] = message[4]`) | G* | base: no BEGIN | F-skew, alias in the same chat. Host: the chat is not opened and is one item. Guest: `chat.localLore[0] === chat.message[4]` |
| T3d-c | One empty array under two root keys | G | none | F plus `copy.emptyA = []` and `copy.emptyB = copy.emptyA`. Host: one RESPONSE, `resultRefusal: 'shared'` checked in T15. Guest: `root.emptyA === root.emptyB` |
| T3i | Two messages of the big chat share an object: the chat stays whole, and the outer split still happens | G* | base: no BEGIN | F-skew. BEGIN is present; one PIECE's only item is the whole chat; the guest keeps identity (both files) |
| T3c | An oversize character holds `self` pointing to itself: it is not opened | G* | base: no BEGIN | F-skew. The character travels whole; in the guest `c.self === c`. Guard only (M21 is equivalent) |
| T4, T6 | A function inside an item; a top-level ReadableStream | G | none | as r1 |
| T5 | Small and unmarked results stay one RESPONSE | G | none | A 10 KB marked result; a 1.5 MiB marked result with one array of 150 × 10 KB items; F unmarked (`collectTransferables` spy called) |
| T7 | A visible page yields between every two consecutive posts | G* | base: no RESULT_* | F. The event log matches `BEGIN (yield PIECE)+ yield END` |
| T7b | A small call dispatched after PIECE 0 resolves before PIECE 1 (MC-11272) | G* | base: no PIECE | F plus `small: () => 1` |
| T8a–e | Malformed input: seq order; bad slot; overflow; early END; incomplete END | G* | base: stays pending | as r1 (`factory.bridge.test.ts`); rejects with `/Malformed result transfer/` |
| T8f-a | A PIECE whose path names a missing step | G* | base: stays pending | hand-built messages; rejects as malformed. Guard only: a missing step also fails the length-0 check |
| T8f-b | A PIECE whose path names an inherited array (E1) | G* | base: stays pending | In the guest realm, `Object.prototype.__risuT8f = []` (deleted in `finally`). BEGIN has root `{}` and slot path `['__risuT8f']`, then a PIECE with one item. Rejects as malformed; `Object.prototype.__risuT8f.length === 0` |
| T8g | A BEGIN whose root is not an object | G* | base: stays pending | hand-built messages |
| T8h | PIECE and END after the request has gone (E5) | G* | base: no transfer state | The rig deletes the reqId from `pendingRequests` after BEGIN, then posts PIECE and END. No throw (no error event); the transfer entry is gone |
| T9 | A host error RESPONSE mid-transfer rejects; later pieces are ignored | G* (reclassify as G if it passes on the base) | see r1 | as r1 |
| T10, T11, T12, T13, T13b, T16 | Post failure; terminate; concurrent transfers; forgery; interleaving; hidden page | as r1 | as r1 | as r1 |
| T14 | The choke point has ended at the first post for the reqId | G (passes before and after) | none | F with real busyActions: `chokePointInFlight('pluginBridge') === 0` at the first post |
| T15 | MEASURE fields | G* | base: no `resultSplit` | `pluginCostMeter.svelte.test.ts`. Split: the fields of §4. A marked 10 KB result gives `resultSplit:false, resultRefusal:'small'`; the T3 and T3d-c data give `'shared'`; an unmarked call has today's exact field set |
| T20 | `getCharacterFromIndex`, live: a large character splits | **R** | b90a6cef1: unmarked, so one RESPONSE, and the BEGIN assertion fails | New `tests/v3ResultSplit.svelte.test.ts`, with the v3ChatAlt mock set, the real `SandboxHost` through `vi.importActual('../factory')`, and a copy of `makeHostRig` with the cloning spy. A DBState character with one 3.6 MiB chat; the getter's result is served through the host. BEGIN is present, and every PIECE is within the cap |
| T21 | `getChatFromIndex`, live | **R** | same | the same chat; within the cap |
| T22 | `getChatFromIndex`, archived | **R** | same | an archived stub whose unit, through the `readColdStorageItem` mock pattern of `v3ColdCharacters`, holds that chat; within the cap |
| T23 | `getChar` and `getCharacter` | **R** | same | `getCurrentCharacter` mocked as `$state.snapshot(DBState.db.characters[i])`, which is the real function's body, as in v3ChatAlt; both names asserted |
| T24 | `getCharacterFromIndex`, archived: stays one RESPONSE | G (passes before and after) | none | the large character as an archived unit |
| T25 | A private-only character holding a `Uint8Array(64)` keeps today's transfer path | G | none | T20 plus the typed array: one RESPONSE whose transfer list holds that buffer |
| D1 | Walk cost, uniform and skewed (re-walks included), against one `structuredClone` | D | n/a | a scratch script under %TEMP%, not committed |

## Mutants to kill
Each mutant is applied on its own, as a scratch copy.

| # | mutant | killed by |
|---|---|---|
| M1 | no threshold | T5 (1.5 MiB result) |
| M2 | no cross-item ownership check in the walk | T3 |
| M2d | Date or RegExp not registered | T3-date |
| M2b | layout owner equal to the first item owner allocated (off-by-one) | T3b-0. A collision with a different item is killed only if it hits `characters[3]` (T3b-3) |
| M3 | no private-copy gate | T5 (unmarked F) |
| M4 | no transferables gate | T6 (T25 passes under M4, because the walk refuses the typed array) |
| M5 | no yield inside the loop | T7 |
| M6 | no guest seq check | T8a |
| M7 | no overflow or completeness check | T8c, T8d/e |
| M8 | END skips `reconstructStreamsFromPorts` | T2b |
| M9 | no `cancelled` check | T11 |
| M10 | post failure swallowed | T10 |
| M11 | wrong slot index | T2, T12 |
| M12 | grouping ignores the cap | T1 |
| M13 | `endInFlight` moved after END | T14 |
| M14a | no `i in` check | T2v-a |
| M14b | no `Object.keys` length check | T2v-b |
| M15 | no hidden-page skip | T16 |
| M16 | depth 0 | T1s |
| M17 | depth 1 | T1s |
| M18 | no depth limit | T1d |
| M19 | an inner refusal cancels the outer plan | T3i (host) |
| M20 | the inner plan reuses the outer owner map | T1s; T3i (host: the whole character, not the chat, becomes the only item of its piece) |
| M22 | shell built by assignment | T2s (own `__proto__`) |
| M23 | mark removed from the live branch of `getCharacterFromIndex`, from `snapshotChat` or from `getGatedChar` | T20, T21/T22 and T23 respectively |
| M24 | archived `getCharacterFromIndex` marked | T24 |
| M25 | a private-only result skips `collectTransferables` | T25 |
| M26 | `isPrivateCopy` ignores the plain mark | T1 |
| M27 | guest path resolution accepts an inherited or missing step | T8f-b |
| M28 | O1: slot element registered without the ownership check | T3d-a, T3d-b |
| M28b | O1: element duplicates checked only within the same slot (per-slot seen set) | T3d-b |
| M28c | O1: slot array registered without the ownership check | T3d-c (empty slots get a fresh `[]` per key, so the guest sees two arrays) |
| M29 | guest append with a value-only descriptor | T2 (descriptor check) |

Equivalent, not listed:
- **M8's other half.** Dropping only `deserializeResult` changes nothing for these roots, because none of them is a `REMOTE_REF` or `CALLBACK_STREAMS`.
- **Guest `defineProp` replaced by assignment.** It differs only if a plugin defines index setters on `Array.prototype`, and such a plugin would only fool itself.
- **M21, the container not registered in the inner plan** (Gate 1 r2 E1). A walk that reaches the container walks its keys. An opened container always has a non-empty slot array, which is owned by a slot owner, so the walk refuses there anyway. T3c stays as a guard.

## 6 Note 9 device row
The route is as in r1 §6: MEASURE builds of the base and of the fix, synthetic data, a device-runner subagent, and CDP. The synthetic plugin calls each of these 5 times: `getDatabase`, `getCharacterFromIndex(big)` and `getChatFromIndex(big, 0)`.

- **Fixtures:**
  - the uniform 13.9 MiB library;
  - a skewed library of the same total, where one character holds one chat of 6 to 8 MiB.
- **Record:**
  - the copy task, separately: the 'read' record's `snapshotMs` for `getDatabase`, and the bridge `fnMs` for the getters;
  - `resultPlanMs`, `postMessageMs`, `postMessageMaxMs`, `resultPieces`, `resultOpened`, `resultRefusal` and `wallMs`;
  - the worst host frame gap during delivery, and the worst over the whole call, copy included;
  - the frame's long tasks;
  - `onHealth` slow or unresponsive events during delivery.
- **Binding:**
  - For every call, the hash and the key and item counts equal the base's.
  - No error, and every promise resolves.
  - Unloading during a transfer leaves only the frame-gone teardown.
  - Send the app to background during a split transfer (`input keyevent HOME`) and return: the call resolves with the base hash.
- **Soft (MC-7895):**
  - worst gap during delivery of about 150 ms or less, for both libraries;
  - `resultPlanMs` about 10 % of the copy task or less;
  - peak `JSHeapUsedSize` for two concurrent `getDatabase` calls, reported against the base.

  The worst gap over the whole `getDatabase` call is expected to stay at about 0.5 s, because the copy is unchanged (MC-11271). It is reported, not judged.
- I1 is proven by T2, T2s, T2c and T3d, not by JSON hashes, which cannot see holes, `-0`, types or sharing.

## Expected files
- `src/ts/plugins/apiV3/factory.ts`: about +285 lines.
  - Host (~200):
    - `planContainer` with O1, opening, grouping and shells (~115);
    - the pump and cancellation (~60);
    - the `handleCall` hook, constants and MEASURE (~25);
    - `MsgType` entries.
  - Guest (~85): three branches, path resolution, the bound helpers and the no-longer-pending drop.
- `src/ts/plugins/apiV3/pluginCopy.svelte.ts`: `markPrivateCopy` and `isPrivateCopy`, plus the contract comments (~25).
- `src/ts/plugins/apiV3/v3.svelte.ts`: one import and three marks (~6). The `getDatabase` line is unchanged.
- `src/ts/plugins/pluginWriteTurns.ts`: comment only.
- Tests:
  - new `factory.result.test.ts`;
  - `factory.bridge.test.ts`, new describe;
  - new `tests/v3ResultSplit.svelte.test.ts`;
  - `tests/pluginCostMeter.svelte.test.ts`.
- No locale, format or migration change.

## Risks and trade-offs
- **Walk cost.**
  - Gate 1 inferred 25 to 45 ms on the Note 9 for 13 MiB of uniform data. Skewed data walks the oversize subtrees again, up to 3 times in total.
  - The walk runs on every private-copy result, so every `getChar` call pays it on its own copy, at about 0.25× the cost of the post clone that happens anyway.
  - If D1 and the device row show the plan above about 10 % of the copy task, one `pluginWriteYield()` goes before the walk (advisor C). That is a soft performance change only.
- **Small pieces.** Every non-empty top-level array of an opened container is its own slot. Accepted.
- **Inner refusals.** Sharing or a second reach inside an oversize item leaves that item whole, with no piece bound for it. At the root, it refuses the whole split. Both are counted in MEASURE.
- **Large root values.** A large non-array root value rides in BEGIN, which is no worse than today.
- **Raw window listeners.** A plugin that listens to raw window messages sees `RESULT_*` (r1).
- **Stale data on Android (advisor Q4).** Live state may change between the snapshot and the moment the plugin holds the data. MC-11271 promises a consistent snapshot, not a fresh one.
- **Tier.** Tier 2 critical contract. Gate 2 goes to opus-reviewer.

## Premises
- **REOPENED (source read at b90a6cef1):**
  - `planWrite` registration (`factory.ts:532-595`). It checks `owners.has(...)` before every `owners.set`: on top-level slot arrays (`:549`), top-level objects (`:563`) and elements (`:587`). `estimateWalk` refuses a foreign owner (`:500`). This is the model O1 generalises.
  - The chat type has the arrays `message` (`database.svelte.ts:2105`) and `localLore` (`:2108`), which T3d-b uses.
  - The archived branch of `getCharacterFromIndex` is `readArchivedCopyOrThrow(stored).then((copy) => withoutAlt(copy))` (`v3.svelte.ts:1464-1466`), for the E6 option.
- **INHERITED FROM r2 (REOPENED there, not re-read this round):**
  - `handleCall` and its order;
  - the guest RESPONSE branch;
  - `estimatePayloadBytes` units;
  - `reconstructStreamsFromPorts`;
  - `pluginCopy.svelte.ts`;
  - svelte 5.57.3 `clone.js`;
  - the getter copy proofs, also confirmed by Gate 1 r2;
  - the archived `getCharacterFromIndex` trace, which is PARTIAL.
- **INHERITED FROM GATE 1 r2 (executed there):**
  - `estimatePayloadBytes` of an `items` array is 16 plus the sum of the item sizes;
  - a value-only descriptor gives non-writable, non-enumerable indices;
  - `Object.assign` with an own `__proto__` changes the prototype;
  - a duplicate element keeps its identity in one clone and loses it across two slice clones.
- **INHERITED FROM SIZING:** the Note 9 and PC numbers; the 13.9 MiB fixture; the `v3replay.js` route and MC-9950/9951.
- **INHERITED FROM ADVISOR:** the enumeration of the 26 `get*`/`read*` members of `v3.svelte.ts`, and the dispositions of the getters that are not marked.
- **INFERRED:**
  - the walk costs;
  - that `vi.importActual` gives the real `SandboxHost` with the same `pluginCopy.svelte` module instance as `v3.svelte.ts`. If it does not, the new suite drops the `../factory` mock instead, and the assertions are unchanged;
  - that M28c is not masked by the element check. It is not, because T3d-c's array is empty.

## Open items
- **E6, orchestrator scope choice; not a product question.**
  - MC-11273 already settles coverage. What is open is a cost choice.
  - **Option A (this plan, recommended).** Keep the archived branch of `getCharacterFromIndex` unmarked. A follow-up ticket finishes the copy trace in the Premises and then marks it without an extra copy.
    - Reason: the alternative adds a synchronous host copy of one character. By ratio from MC-11270/MC-11271 (INFERRED), that costs about 0.1 s for a 3.6 MiB character on the Note 9, which is the same order as the frame task it removes.
  - **Option B.** Change that branch to `.then((copy) => markPrivateCopy(withoutAlt($state.snapshot(copy))))`.
    - svelte `clone.js` copies every plain object and array, and the walk refuses non-plain leftovers. The archived `getChatFromIndex` branch already relies on this.
    - Test delta: T24 becomes an **R**. On b90a6cef1 the result is unmarked, so one RESPONSE carries it and the BEGIN assertion fails. The fixture is unchanged, and the assertion becomes "BEGIN is present, and every PIECE is within the cap".
    - Mutant delta: M24 is replaced by "mark removed from the archived branch", killed by T24.
    - Expected files: +1 line in `v3.svelte.ts`.
- No location survey is needed.
- Artifacts: this file only, which overwrites `PLAN.md`. `PLAN-r1.md` and `PLAN-r2.md` are kept unchanged.
