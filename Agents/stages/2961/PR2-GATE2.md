[EDITORIAL]

# Gate 2, round 1: PR #3018 (#2961 part 2, the writer)

Commit reviewed: abd9f2a6df3dcd43eafd73cb34fdc3c3d79d4af0 on `claude/rerollmem2`, diff `b10ed3a50...abd9f2a6d`. The worktree was clean before and after.

## Summary

- No SUBSTANTIVE finding. I found no way for a chat to come back different, for a kept reroll to get a wrong, short, empty or null memory, for an untouched chat to be converted by a normal save, or for a tree to name a pool unit without the token.
- Two EDITORIAL findings: the PR body is still the work-in-progress draft, and one file comment says more than is true.
- Both D1 figures that go to the maintainer are correct (question 8).
- When I looked, the unit test shards on abd9f2a6d were still pending. The type check and build job, the image builds and the Node smoke test had passed on that commit. The merge still needs the shards green.

## Findings

### E1. EDITORIAL, before merge: the PR body is a draft

It says "Work in progress, not reviewed" and that four guards fail, which is no longer true. It lacks what the handoff, the plan and the checklist require:

- the release note text of MC-16681 (older versions cannot open the data after the update);
- the damage risk in the words the plan's Risks section demands (MC-16684);
- `Closes #2961`;
- the cost of the item rule in the extreme chat (checklist item 8; D1 measured 29 ms, worst run 69);
- the plan's known limitations, and the D1 side effect that a converted character under 1 MiB stored is checked in one stretch at put-back.

Add one more line to the limitations. "Save mine" after a conflict between two open pages (`rewriteAll`) and an import also write existing kept rerolls in the new form, although they did not change.

- Steps: two pages open, both changed, the person keeps this page's data. Occasional use.
- Loss: none. That save writes every loaded unit under a new key anyway, so it agrees with MC-16683 ("rewritten only when its kept rerolls are being saved anyway").
- Executed: the probe wrote 2 type 25 units and the token.

### E2. EDITORIAL: comments in `codec/altShare.ts` and `codec/chat.ts`

- The file comment of `altShare.ts` says "The stored form depends only on the records". That holds for the bytes of the shared form, not for which form a chat gets: an unconverted chat keeps today's form because of its previous units. `altRefsOf` in `codec/split.ts` states it correctly. Say "the bytes of this form depend only on the records".
- In `todayAltUnits`, the comment names `sealChunks`, but the code now calls `greedyGroups`.
- `TodayAltUnit.prewritten` is exported and documented, but nothing outside `todayAltUnits` reads it. It can be local.

## Non-blocking improvements

- **W8, "several units":** its fixture seals exactly 2 records into every unit (executed: 15 groups of 2). A mutant that gives every kept unit the count of the first one (O1) therefore passes both the writer and the reader suite, although it makes a store with uneven units unreadable. W23's twin in today's form kills it by accident. Records of uneven size in W8 would catch it where it belongs. The code itself is correct.
- **`reuseAll`, claimed-key check:** no test covers it (O4 survives). It matters only for a tree that names one unit twice in a chat, which the app never writes.
- **Memory charge, `Math.max(stored, ...)`:** no test covers the stored side (O5 survives).

## Answers

**1. Loss: none found.**
- A random history probe ran the real save encoder over a memory store: 792 counted saves in 99 worlds, with 258 restarts, plus a first 45 s run whose counts were not recorded.
- It started from stores written by the b10ed3a50 encoder in about 80 % of the worlds.
- Contents: malformed and plugin-shaped values, own `__proto__` keys, lone surrogates, items nested 511 to 513 deep, duplicate items and records, 140 KB records, missing, duplicate and `~0` chat ids, reorders, copies and deletions.
- Every written unit parsed. Every tree read back equal to the live data, through this build's reader and through the b10ed3a50 reader. No save changed its input, and no key was named twice in a tree.
- By reading: `shareAlt` copies the record, `mem` and the store before it writes a `null`.

**2. Conversion trigger: correct in every normal path.**
- In the probe, 1,879 unconverted chats and 999 converted ones with unchanged kept rerolls kept exactly their Refs. This covers whole and narrowed passes, reorders and restarts. 214 changed chats got the shared form and 21 that hold nothing to share got today's form.
- Digests not known yet: a character loaded after a boot without its units writes 0 type 25 units, because `ensureDigests` flushes the queue first. Without the flush it writes 4, so that call is what protects the ruling. A fault while hashing would convert early without loss (rare).
- `advancePrevious` keeps the digest of an unchanged unit, and a queued hydration follows the new encoding (read). The fast-forward cases of W15a pass, and mutant N5b makes them park.
- A chat without a usable id converts when its position changes. This is in the plan's Risks.

**3. `reuseAll`: a miss leaves nothing behind.**
- It only fills a local list before the outcome is known. Measurement counters are the one exception, in measurement builds.
- `finishTree` builds the unit index from the units of this encode plus those of carried owners, so a removed `alt` identity does not linger, and `putReusing` cannot take a key the current tree no longer names.
- Reused keys come only from the acknowledged encoding, as for message chunks.

**4. Token: I could not falsify your conclusion.**
- The entry from `held.alt` reaches the tree only through `emitCarriedChat`. I removed the token from the earlier manifest by hand, saved with that chat carried and unread (0 reads of `alt`), and the manifest still got the token.
- Whole carried entries and view entries rely on `carryManifest` and the previous manifest. After a fast forward that is the peer's manifest.
- `finishTree` has three callers; all use one encoder for the whole tree. The import adds the base's tokens. The `.rtb` restore and the sync pull take the union of the source's and the target's. The `.rtb` export copies the manifest's list.

**5. Bytes that must not change: unchanged.**
- 10,106 units of 120 random databases are byte-equal to those of the b10ed3a50 encoder, 867 message chunks among them. Databases with shareable memory were compared without their alternatives, shards and manifest.
- `goldenVectors.ts`, `sharedAltFixture.ts`, the captured fixture, `format/`, `src/ts/drive` and `src/ts/process` have no diff.
- W19 compares real `.bin` bytes with kept branches in the file.

**6. Memory charge: an upper bound in all 26 shapes I measured.**
- Desktop Node 26.13, real heap against the charge. The tightest are fractions in lists (1.03 times the heap) and one-item lists (1.17).
- Objects stay cheap up to 1,001 keys and are hash tables at 1,100, so the 1,000-key limit is on the safe side.
- For a character without a pool Ref the formula and its inputs are the old ones (read; W24 and N18 guard it).

**7. Tests: they prove what they claim, apart from the W8 gap above.**
- R12 and R14 are not weaker. R14 still compares today's units with the captured frames, and now also proves that a store holding them keeps them. The profile taken out of its list has its own test.
- I found no second vacuous test like the first W19.
- Six repeated table mutants were killed by the right scenario: N3 (new W3), N4 (W8 and others), N5b (fast forward takes and conflicts), N9b (W16), N12 (W14), and N16 from its log (W22 to W24).

| Own mutant | Result |
|---|---|
| O1: every kept unit gets the first count | survives the writer and reader suites; killed by W23 and by my probe |
| O2: only the first record is asked for a shared list | killed, W1 to W5 |
| O3: the second HypaV2 list overwrites the first store copy | killed, 19 failures |
| O4: no claimed-key check in `reuseAll` | survives |
| O5: stored bytes left out of the charge | survives |
| O6: `hypaV2Data.chunks` not shared | killed |
| O7: `mem` not copied before writing | killed, W6 |
| O8: only the first unit of today's form is written | killed by `codecChatAlt.test.ts` and by my probe |
| O9, O10: `reuseAll` accepts any unit of the same length | killed by `codecReuse.test.ts` and by my probe |
| O11: a changed chat may be carried | killed |

**8. Deviations, comments, script.**
- The deviations in `code1.md` are acceptable and described correctly. No product caller passes `cap` to `splitChat` (searched).
- Comments: see E2. The others I checked against the code are right.
- The measurement script does prove its limits. It asserts the 75 / 90 / 90 / 90 % bounds, the equality of the `none` rows with the recorded ones, and the token. On the build without a writer it fails ("expected 0 to be greater than or equal to 0.75"). Conversion size and times are printed only, which fits the plan.

**The two D1 figures are correct:**

| Figure | D1 | My run |
|---|---|---|
| First conversion, extreme HypaV2 chat | 9.22 MB type 25, 9.36 MB in total | 9,224,222 and 9,359,663 bytes, identical |
| Extreme save time against before | 1867 to 749 ms, 0.40 | 2464 to 809 ms and 2075 to 946 ms, 0.33 and 0.46 |

The time ratio is noisy, but 0.40 is a fair figure. Applied to the 1.5 s the maintainer was told, it gives about 0.5 to 0.7 s.

Also confirmed: size cut 76.7 % (small), 95.1 % (extreme) and 95.5 % (extreme HypaV2); first conversion of the extreme HypaV3 chat 5,815,106 type 25 bytes.

## Maintainer questions

None from this review. The two D1 figures are already on their way.

## Accepted limitations checked

- MC-16684: a damaged pool unit costs only the saved memory of the kept rerolls that use it (W18 executed, on a store the real writer made). The reopen trigger did not fire.
- MC-16681 and MC-16683 are followed. The release note itself is part of E1.

## Executed

All in scratch copies of abd9f2a6d, every vitest run through `lightrun.mjs` with `--maxWorkers=2`.

| What | Exit |
|---|---|
| `zz_probe1.test.ts` (random histories), 3 seed ranges, 45 s each | 0, 0, 0 |
| `zz_probe2.test.ts` (late digests, save mine, carried token, bytes against the base) | 0, 6 passed |
| Unmodified `codecAltSharedWriter`, `.bin`, `verdictShadowShared`, `codecChatAltShared` | 0, 121 passed |
| `mutate.mjs` with 18 runs (5 repeated, 11 own, O1 and O8 a second time on other suites) | as in the tables |
| Script parts `size:0`, `size:3`, `hypav2:3`, and `time:recorded` twice on each build | 0 |
| Script part `size:0` on the base (control) | 1, as intended |
| `node --expose-gc charge.cjs` | 0 |

## Only read

`deferredPrevious.ts`, `advancePrevious.ts`, `previousOfTree.ts`, `residency.ts`, the scoped encode and its verdicts, `importTree.ts`, the manifest and token code of restore, export and sync, `ffMergeOracle.test.ts` in its unmutated form, the `.rtb` token test, the GC test, and the 0.1.5 check in `d1.md`.

## Not checked

- `pnpm check`, a build and the full suite (by your instruction). CI was not finished.
- Any phone, browser, Tauri or Node server run.
- The 0.1.5 check was not repeated. The remaining size tiers, the idle-check times and the put-back times were not repeated either.
- The remaining mutants of the table were not repeated.

## Artifacts

Folder: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/rerollmem2/g2r1/`

- Copies `a`, `b`, `c` with their `node_modules` junctions left in place. The product files are restored; `b` and `c` were compared with the worktree and are equal. Each copy also holds `store2base`, the base version of the store.
- `probe1.body.ts`, `probe1-*.log`, `probe1-*.stats.json`, `probe2.log`, `probe2.json`, `charge.cjs`, `groups.json`
- `mutate.mjs`, `mutants.txt`, `m-*.log`, `clean.log`, and the script results `h-*.json` and `h-*.log`
