[EDITORIAL]

# Gate 1, round 2: #2961, plan-r3.md

Snapshot: worktree `rerollmem`, HEAD ce6331f57, tree clean. No code of this ticket exists. "Executed" means I ran it in scratch, on `canonicalJson` and `toPlainJson` stripped fresh from this worktree. Everything else is reading and reasoning. No vitest, build or type check was run.

## Summary

- F2 is closed. F1 is closed for every shape round 1 measured and for all chats with up to about 1,000 script variables. Its general sentence ("never too low") is still false for one rare shape (C1). I label that EDITORIAL and say why below.
- The format, the two-PR split and the read path need no change. PR 1 can start.
- Six findings, all EDITORIAL, to carry as numbered checklist items. C1 and C2 matter most. None needs a new plan revision.
- Blocking findings: none. New-risk holds: none. Maintainer questions: none.

## Round 1 findings

| Finding | Result |
|---|---|
| F1 | Closure met for the heavy and extreme shapes: the charge covers the tree, the extreme character is refused again, and W22, W23 and N16 fail on a writer that charges stored bytes alone. `verdictShadow.test.ts` is on the must-pass list. Remaining gap: C1 |
| F2 | CLOSED. The rule sits in the parser, so `checkUnit` answers `damaged` before `poolOf` or the copy sees the item. R16 covers boot, character load, `.rtb` check and export. It fails without the rule, and also fails if only `poolOf` is guarded, because the 1,001-deep item then throws in the copy |
| E1 | ACCEPTED as known limitations, with D1 measuring them |
| E2 (solved another way) | ACCEPTED. With `ChatAltUnit` unchanged, lines 335 and 357 keep their types (type reasoning) |
| E3, correction about the asset filter | ACCEPTED. `ReferencedSetBuilder.resolve` assembles only owners in `unusable`; with usable lists the second export stays exact. R13 and M10 match the source |
| E3, other items; E4 | ACCEPTED |
| Improvements 1 and 2 not added | ACCEPTED as known limitations |

## Findings

### C1. EDITORIAL, known-limitation unless the one-term fix is taken (PR 2). "The charge may be too high, never too low" is false for objects with more than about 1,000 keys

V8 stores an object with more than about 1,020 keys as a hash table, which costs 60 to 80 bytes per key here. The new count has no part for keys. Stored bytes do count key text, but `max(stored, text + 13 * scalars)` drops them when the text side wins. Executed (`g1r2-charge.cjs`, `g1r2-charge2.cjs`; 150 records, each with its own strings; MiB):

| Shape | Heap held | Charged today | Charged by r3 |
|---|---|---|---|
| 1,000 script variables, 40 summaries, Korean | 19.3 | 55.7 | 25.0 |
| 1,100 variables, same | 25.4 | 56.9 | 25.7 |
| 1,500 variables, same | 33.8 | 61.9 | **28.1** |
| 3,000 variables, same | 53.1 | 80.5 | **43.1** |
| 1,500 variables, 180 summaries | 82.4 | 206.9 | 91.0 |
| Plugin items holding a map of 1,030 numbers (60 records) | 150.6 | 168.7 | **68.5** |
| Plugin items holding a map of 1,030 booleans (60 records) | 112.9 | **92.8** | **68.5** |

Why this does not block:

- It needs more than about 1,020 script variables in one chat, or a plugin's own map of that size inside one memory item.
- With script variables the charge is 8 to 19 % too low. In round 1 it was up to 3.3 times too low, and the extreme chat was wrongly admitted. That is gone.
- Only the memory budget is affected. No stored byte and no verdict changes.
- Today's formula is not a strict bound either: the last row is already too low at HEAD. The existing guard checks measured shapes only.

I weighed SUBSTANTIVE, because round 1's closure sentence was general and today's charge does cover the script-variable rows. The size, the rarity and a one-term fix inside a function PR 2 already edits decided it. If you disagree with the label, that is a question for an arbiter.

**Checklist item.** For a converted character, let `weighPlain` also add 64 bytes for each own key of an object with more than 1,000 keys. By arithmetic on the logged rows this covers every row above and the 1,500-key maps (`g1r2-fix.log`). Add a W22 case with 1,500 script variables. If the term is not taken, limit I12, A14 and the code comment to "for the measured shapes; too low for objects with more than about 1,000 keys", and put one line in the PR body.

### C2. EDITORIAL. Mutant M20 cannot be killed as written

"The item rule is recursive" gives the same answers as the rule when it keeps the depth limit: it stops at level 513 and never overflows. Executed (`g1r2-item.log`): recursive with the limit answers `false` at 20,000 deep; only recursive without the limit throws `RangeError`. Restate M20 as "recursive, and the depth is checked only after the descent", or drop it. M17, M18 and M19 are sound.

### C3. EDITORIAL. The test for two items under one id needs `idOf` in more places

R17 expects strict assembly to throw and tolerant assembly to drop the key. Section 2 gives `idOf` to `poolOf` only, so a stub cannot reach `resolveAlt` or `firstUnresolved`. Let both take it as an optional argument, or limit R17 to `resolveAlt` and `poolOf`.

### C4. EDITORIAL. The changed type barrier no longer covers casts that keep the old name

With `ChatAltUnit` unchanged, a leftover `as ChatAltUnit` on a parsed body still compiles and gives plain `AltRecord`s. In r2 every cast received the union by itself. The four casts are in `assembleChatEntry`, `bodyCountMismatch`, `leafFallback.ts` and `classifyRtbUnitAlone`. The plan names only `codec/assemble.ts` and `leafFallback.ts`. The missing one reads only a length, so nothing breaks. Change all four, and add `rtb/unitCheck.ts` to PR 1's file table.

### C5. EDITORIAL. The 0.35 ms cost of the item rule covers the reader only

The writer checks every occurrence, not every distinct item. For the extreme shape I measured 15 to 43 ms per encode (`g1r2-rulecost.log`). That is small beside the 0.4 to 0.6 s encode. State it, and make step 1 of "Choice of form" stop at the first list that qualifies, so an unconverted chat reaches the probe without checking the rest.

### C6. EDITORIAL. Small corrections

- `characterPutBack.ts` is in `src/ts/process/memory/`, not in `store2/`.
- `resolveAlt` must put lists back into a shallow copy of the record, `mem` and the store, not run the whole record through `toPlainJson`. A record whose other fields are nested too deep would otherwise throw, which it does not do today.
- `firstUnresolved` returns an index among the units it was given. `checkAltMemory` must map it to the Ref, because a damaged record unit has no body and shifts the positions.

## The new parts, one by one

1. **Item rule.** It cannot refuse real data. `plainValue` turns non-finite numbers into `null` and refuses more than 1,000 levels. An item starts at level 9 of a character, so 992 levels is right. Items of 513 to 992 levels stay in the record by the writer's use of the same function.
2. **Same rule on both sides.** The canonical text of a parsed item equals the text written. Executed with a lone surrogate, `__proto__`, number-like keys, `-0` and exponents. So the reader's id equals the writer's.
3. **Charge formula.** Unconverted characters keep today's charge, so none is newly refused. The condition can be read where the plan needs it: `base.acknowledged` is the shard entry, whose `alt` Refs carry the count. The claim about converted characters is worded correctly. The bound itself: C1.
4. **Duplicate ids.** "Unresolved" does not depend on the order of the units, and the writer avoids the state by falling back to today's form.
5. **Consistency.** Nothing needed from r2 was lost, and I found no contradiction beyond C1 to C6. The four sizes, V1 to V4, the format table and the PR split are unchanged.

## Test check

I traced each new test against an implementation without the fix.

- R2, R4, R7, R16, R17 and W22 to W25 fail on the mutants the plan assigns to them, except M20 (C2).
- W22 to W24 cannot be reproducers, as the plan says: no converted chat exists before PR 2.

## Reused from round 1

Still valid, because r3 did not change them: the vectors (recomputed in Python), wrong-memory handling, the flag and fallback logic, the probe and its overrides, the token paths, fast forward, the state between the two PRs, `.bin`, and the "no change" list. The ruling on the one-time conversion write (accepted, MC-16683) stands. The second cost, 1.4 to 2.1 % for a chat with one kept reroll and up to about 25 % for lists at the 64-byte minimum, is disclosed and acceptable.

MC-16684 record: its invariants hold in the design, now also for an invalid pool item. No reopen trigger fired.

## Maintainer questions

None.

## Simpler path (MC-777, advisory)

None found for the format. For the charge, the cause is a formula that estimates heap from two different sources and takes the larger one. One estimate taken only from the tree, keys included, would be simpler to reason about. It would change the charge of unconverted characters, so it does not belong in this ticket.

## Evidence

**Executed**

- `r3-hostile` table, repeated with my own script, plus the recursion question: same results.
- Heap against charge: 28 script-variable rows and 15 map rows, desktop Node 26, 64-bit, one run each. Stored bytes in these rows are my own estimate of the new form (records without lists, ids, one pool).
- Cost of the item rule per occurrence.
- `git diff --stat` 038304591..HEAD for `store2` (only `commit.ts` and one test) and the file list of `claude/wsconflict` (it does edit `split.ts`, `scoped.ts` and `saveEncoder.ts`).

**Read**

- `format/schema.ts`, `format/types.ts`, `codec/normalize.ts`, `codec/assemble.ts`, `codec/chat.ts`, `treeBytes.ts`, `leafFallback.ts`, `rtb/unitCheck.ts`, `rtb/referencedSet.ts`, and the parts of `saveEncoder.ts`, `codec/scoped.ts`, `bootDispatch.ts`, `fastForward/read.ts`, `rtb/exportClosure.ts` and `rtbVerify.ts` the plan relies on.
- The list of all callers of `readUnit` and `checkUnit` outside tests (search). I opened the `checkUnit` callers that can meet type 25; each answers `damaged` as the plan's table says. I did not open every `readUnit` caller.

**Not checked:** Android WebView heap, `pnpm check` of the type barrier, and the 71-test run the plan cites (I read its log only).

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/rerollmem/`: `gate1-r2.md`, `g1r2-charge.cjs`, `g1r2-charge.log`, `g1r2-charge2.cjs`, `g1r2-charge2.log`, `g1r2-item.mjs`, `g1r2-item.log`, `g1r2-fix.cjs`, `g1r2-fix.log`, `g1r2-rulecost.cjs`, `g1r2-rulecost.log`. My runs also rewrote `r3-normalize.mjs` and `r3-canonicalJson.mjs` with the same content, because `r3-real.mjs` generates them. No repository file was changed.
