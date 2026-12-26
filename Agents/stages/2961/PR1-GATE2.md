[EDITORIAL]

# Gate 2 round 1, PR #3011 (#2961 PR 1, reader)

Commit reviewed: a94e9c3d38f8303a01834fc5fa9f4ca5a403b5d2, the PR's head. The worktree was clean before and after. Diff: `git diff origin/main...a94e9c3d3` (merge base 98adb4fd9).

## Summary

No blocking finding. The code can go in as it is. Two sentences in the PR body are wrong or unclear and should be corrected before the merge (E1, E2). That needs no code change and no new review. The other points are known limitations or optional.

No open new-risk hold. No maintainer question.

## Findings

### E1. EDITORIAL, fix-in-this-PR (PR body): "all 27 planned ones" is wrong
- `PLAN.md` lists 24 mutants for PR 1 (M1 to M24), and the dispatch of code2 also asked for "M1 to M24". M25 (old id pattern), M26 (index to Ref) and M27 (whole record through `toPlainJson`) were added during the work.
- The number 36 with variants is right.
- Correction: "all 24 planned ones and three added ones (36 with their variants)".

### E2. EDITORIAL, fix-in-this-PR (PR body): the size sentence names the wrong thing
- The text says "those copies take 413 KiB of disk space instead of 235 KiB". 413 KiB is the whole small chat; 235 KiB is the same chat without memory copies (`PLAN.md` section 5: 423,040 and 240,633 bytes). The copies are about 178 KiB of it. The heavy chat has the same problem: 13.7 MiB against 1.6 MiB.
- Correction: "With those copies the measured chats take 413 KiB instead of 235 KiB ...".

### E3. EDITORIAL, known-limitation: one unit named with count 0 and with another count stops the start
- Steps: a shard with a valid checksum names the same type 25 unit twice, once as a pool unit (count 0) and once as a record unit. The count check withholds the bytes and raises only the `altMemory` flag. `createLeafFallback` then skips the count-0 Ref but still reads the other one, and throws `CodecAssembleError`. At boot that is the `assemble-failed` stop.
- Executed: counts 3 and 0, in both orders, throw. Counts 3 and 5 open with the flag `alt`, so the older rule covered this kind of mismatch.
- Likelihood: I found no way to get there in the app. No writer produces it, and random damage breaks the checksum first. An `.rtb` with such a shard is refused before the restore, because `verifyClosure` compares the count at every edge (read, not run). I did not trace whether a sync pull compares counts; that folder holds only the user's own data.
- Loss: none stored. The start would stop.
- Without a path it is not a blocker under point 1 of the review rule. An optional small fix fits PR 2: in the fallback, also skip a unit with an `altMemory` flag whose bytes are not in the source.

### E4. EDITORIAL, known-limitation: "every other chat strictly" has no test
- My mutant O3 (`let tolerant = true` in `leafFallback.ts`) survives `leafFallback`, `residency` and `codecChatAltShared` (203 passed).
- In a real read the boot check and the assembly use the same `poolOf`, so an unresolved id is always flagged first. The mutant changes nothing a person can see today.
- This rule would only matter if the two ever disagreed. A test is optional.

### E5. EDITORIAL, known-limitation: the load notice is slightly too general
- `coldStorageAltMemoryDropped` says "If you show one of these replies, the chat keeps its current memory", in all eight languages.
- With several pool units and one damaged, some kept rerolls of that chat still have their memory. Showing one of those brings its own memory back, as today.
- Likelihood: rare (needs a damaged unit). Loss: none; the current memory is parked with the departing reply. The plan contains this wording. No change needed.

## The questions of the brief

1. **Wrong, short, empty or `null` memory; change of the live memory:** not falsified. In 250 seeded rounds each reroll had exactly its memory or lacked the store key. The live HypaV3 memory was unchanged in every round.
2. **Damage stops something, or is not told:** not falsified for damaged, missing, dropped or miscounted units and for hostile items. Every loss in the fuzz raised a flag of the right part. The only exception is E3, which has no path.
3. **A stored byte changes, or the new form is emitted:** no. The writer lines in `codec/chat.ts` are unchanged. `buildManifest` has no source for the new token; it only survives through `carryManifest`.
4. **Data of 0.1.3 to 0.1.5 reads differently:** no. `v: 1` units take the same path to the same records. The one new refusal is `v: 1` with a top-level `refs` or `pool` key, which no release writes. I compared the encoder with 0.1.5 only, not with 0.1.3 or 0.1.4.
5. **The merge with #2939:** the reader holds.
   - `chatCopy.ts` copies plain live JSON, never stored units.
   - Fast forward reads chats through `assembleChatEntry` (strict). A throw inside `prepareFastForward` is caught and parks with `prepare`.
   - `emitCarriedChat` keeps `ref[3]`, so count 0 survives.
   - The changes of #2939 in `split.ts`, `scoped.ts` and `saveEncoder.ts` concern workspaces only.
   - Section 6 of the plan says `codec/` is unchanged since 0.1.5. After the merge that is no longer literally true, but the 0.1.5 encoder still gives the fixture (below).
6. **Tests and mutants:**
   - The fixture is genuine: the codec and format sources of 038304591 (0.1.5), loaded in place of the current ones, produce it byte for byte.
   - All 36 recorded kills fit the intended defect. M7, M8 and M9 first died by a thrown error and were rerun with assertions, as code2.md says.
   - I repeated M6, M10 and M12 with the same result.
7. **Deviations:**
   - `isPoolIdRun` accepts the same strings as the plan's pattern: non-empty, a multiple of 16, base64url only.
   - The loop in `treeBytes.ts` pushes the same leaves in the same order for the same resident entries. It needs no test.
   - `tolerant` and `onLost` do what the plan asks.
8. **Languages:** I filled the three state words into the new boot line and the changed German line in all eight languages. They state the right loss and that the conversation is intact. Spanish keeps the older gender mismatch ("memoria ... dañado"), which is understandable. The German correction is right. Apart from E1 and E2 I found no false claim in the PR body.

**The two older open items:**
- `STEM_RUN`: the limit here is about 130,000 entries in one list (Node 26), so the PR body's range is right. The effect is stronger than "fails": the `RangeError` is not a `SchemaError`, so it leaves `checkUnit`, which is documented never to throw, and would stop the start (read, not run). It needs that many assets in one list, for example of one character. I see no realistic user there, and this PR does not touch it. The body line could say "stops the start".
- `turns.push(...chunk.turns)`: not worse than described. The writer seals a chunk at 131,072 bytes.

**Known limitation "same summary named very often":** accepted at Gate 1 and named in the PR body. I did not reopen it.

## Non-blocking improvements

- E3's one-line guard in the fallback, with PR 2.

## Evidence

### Executed
All runs went through `lightrun.mjs`, from the worktree root.

| Run | Result |
|---|---|
| 16 named files: the new and extended tests, `localeParity`, `formatGoldenVectors`, `ffUnitsChats`, `ffMergeOracle`, `ffConflictMulti` (`g2r1-run1.log`) | exit 0, 951 passed, 9 skipped |
| Damage fuzz (`g2r1/probe.test.ts`): 250 rounds, 140 with memory loss; flipped, missing, dropped and miscounted units in shuffled order; boot read and `readEntityBytes` | exit 0 |
| Same file: a store whose pool Ref is gone, opened, re-encoded and opened again | today's form (`v: 1`), no flag, same records |
| Same file: scoped save over an archived character in the new form | both tokens kept, opens with full memory |
| Same file: one key with two counts | E3 |
| 0.1.5 codec against the fixture (`g2r1/today.old.ts`) | exit 0; the old sources were loaded and do not know the new token |
| Mutants M6, M10, M12 | killed by the intended assertion |
| Own mutant O1: no skip of a chat whose pool unit is already flagged | killed, 5 tests |
| Own mutant O2: the stored record is written into | killed, 1 test |
| Own mutant O3: the fallback is always tolerant | survives, see E4 |
| `STEM_RUN` limit (`g2r1-stem.cjs`) | about 129,800 entries |

CI on this commit: every job that ran passed, including "Check, build and release check" (which covers the type cases of R6), all six unit test shards and the CI gate.

My first run of the probe failed because it passed a stub to the whole encode, which refuses stubs. That was a mistake in the probe, corrected by using the scoped encode.

### Read only
`verifyClosure`, export and restore of omitted units, fast forward `prepare` and `index`, `emitCarriedChat` and `carriedChatOf`, `manifest.ts`, `chatTree.ts` (`branchState`), `bootDispatch.ts`, the restore basis in `residency.ts`, `announceDroppedAlt`, and the recorded mutant results.

### Not checked
Android or a browser, a two-page fast forward over the new form (PR 2, W15b), read time and memory in very large chats (PR 2, D1), and counts in a sync pull.

### Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/rerollmem/`: `gate2-r1.md`, `g2r1-run1.log`, `g2r1-stem.cjs` and the folder `g2r1/` (probe, configs, old sources, mutant logs). No repository file, git state or GitHub state was changed.
