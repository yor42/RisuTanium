# #2961 PR 1: id pattern fix and mutants

STATUS: both tasks done. All mutants were killed, none survived. The final unmutated run passed (exit 0, 12 files, 859 passed, 9 skipped).

## Summary

- The stack overflow is fixed, and the new R2 test fails with the old pattern.
- A related overflow of the same kind exists in code older than PR 1 (`STEM_RUN`, see Open items). It was not changed.
- One `push(...)` fix in `treeBytes.ts` has no test.
- `pnpm check`, build and the full suite were not run.
- Worktree: `C:\Projects\RisuTanium\.claude\worktrees\rerollmem`, uncommitted. No git writes. The modified non-English locale files in `git status` are not mine and were not touched.

## Fix (Task A)

`src/ts/storage/store2/format/schema.ts`: `POOL_ID_RUN` is replaced by `isPoolIdRun(ids)`: length above 0, length a multiple of 16, and no match of `/[^A-Za-z0-9_-]/`. The accepted set is the same.

`src/ts/storage/store2/treeBytes.ts`, `readTreeBytes`: `second.push(...leavesOf(entry))` became a loop that pushes one leaf at a time. The spread predates PR 1 (PR 1 moved the line) and would overflow for a character with a chat count in the tens of thousands. No test covers this; it is reasoned, not reproduced.

### What was searched

Files: `schema.ts`, `codec/altMemory.ts`, `codec/chat.ts`, `codec/assemble.ts`, `codec/normalize.ts`, `treeBytes.ts`, `leafFallback.ts`, `format/canonicalJson.ts`, `format/assetRefKey.ts`, `store/keyRules.ts`, `assetHash.ts` (grep only). Looked for spread into a call, `Math.max/min`, `fromCharCode`, recursion, and regular expressions with a repeated group.

- `isPoolItem`: its own stack, pushes one at a time.
- `canonicalJson`, `toPlainJson`: recursive, but in the new code they only see pool items, which the parser limits to depth 512. `toPlainJson` also refuses past 1,000.
- `altMemory.ts`: `idsOf` and `resolveAlt` push one at a time. No spread calls.
- `schema.ts`, `leafFallback.ts`: the remaining spreads are object or array literals, which do not use call-stack space per element.
- `findings.flagged.push`, `flatMap` in `treeBytes.ts`: no spread.

## Test changes made in this task

- `codecChatAltShared.test.ts`, R2: a 16 MiB run of ids (no exception, `ok`, one wrong last character gives `damaged`); an item nested 20,000 deep (no exception, `damaged`). The second gives M20 an assertion kill.
- `leafFallback.test.ts`: `openShared` takes the expected flag parts and asserts them before assembly, so M7 and M9 fail by assertion instead of a thrown `CodecAssembleError`.
- `residency.test.ts`: `loadOk` asserts `read.status` is `ok` before the type-narrowing throw (M8a, M8b).

## Failing output with the old pattern (M25)

```
codecChatAltShared.test.ts
R2: the validation table of type 25 a run of 16 MiB of ids is read without an exception: accepted when valid, damaged by one wrong character
AssertionError: expected [Function] to not throw an error but 'RangeError: Maximum call stack size e...' was thrown
```

Plain `node` 26.13.0 probe: the old pattern answers on 1.5 MiB and throws from 8 MiB up.

## Mutant method

Scratch folder `...\rerollmem\mut\`: `mutant.config.mts` (the repository config plus one plugin), `mutants.json` (exact texts, written by `mutants.py`), `run.py`. No product file was edited to mutate. The plugin replaces the text as the module loads and throws unless it is found exactly once; every mutant run recorded `APPLIED`. No run had a suite or import error, a timeout or exit 75. Per-mutant logs and JSON reports are `<id>.log` and `<id>.json`; first-round results are in `results1.jsonl`, rerun results in `results.jsonl`.

## Mutant table

All killed. S = `codecChatAltShared`, L = `leafFallback`, R = `residency`, BD = `bootDispatch`, U = `rtbUnitAlone`, V = `rtbVerify`, G = `formatGoldenVectors`. Paths are under `src/ts/storage/store2/`.

| Id | Mutated file and change | Killed by (failing count) | Message |
|---|---|---|---|
| M1 | `codec/altMemory.ts`: item not copied | S R4 "changing a decoded summary changes no other record..." (1) | `not to be ... Object.is equality` |
| M2 | `altMemory.ts`: unresolved id filtered out, no `onLost` | S R5 "assembleChat throws..." (4) | `expected function to throw an error, but it didn't` |
| M3a | `altMemory.ts`: keeps shortened list | L R7 "a pool unit that is flip..." (6) | records `to deeply equal` |
| M3b | `altMemory.ts`: keeps empty list | L R7, same (6) | records `to deeply equal` |
| M4 | `altMemory.ts`: writes `null` | S R10 "the live HypaV3 and HypaV2 memory stay..." (3) | `expected true to be false` |
| M5a | `altMemory.ts`: drops the record | L R7 (6) | records `to deeply equal` |
| M5b | `altMemory.ts`: drops all of `mem` | L R7 (6) | records `to deeply equal` |
| M6 | `leafFallback.ts`: skips the flagged record unit too | L R7 "a pool Ref that is gone..." (1) | records `to deeply equal` |
| M7 | `treeBytes.ts`: no `checkAltMemory` in boot read | L R7 "a pool Ref that is gone..." (2) | `expected [] to deeply equal [ 'altMemory' ]` |
| M8a | `treeBytes.ts`: no `checkAltMemory` in `readEntityBytes` | R R8 "a pool Ref that is gone..." (1) | `expected 'error' to be 'ok'` |
| M8b | `treeBytes.ts`: `altMemory` not in `droppedAlt` | R R8 "a damaged pool unit..." (10) | `expected 'error' to be 'ok'` |
| M9 | `treeBytes.ts`: `leavesOf` flags `alt` | L R7 "a pool unit that is flip..." (17, also R and BD) | `expected [ 'alt' ] to deeply equal [ 'altMemory' ]` |
| M10 | `rtb/referencedSet.ts`: always `alt` | `rtbReferencedSet` R13 "filters stay exact (inlay list overflowed: true)" (1) | `expected 'all' to be 'filter'` |
| M11 | `altMemory.ts`: stored records unresolved | S R1 (both), R3; 18 in S and G | JSON text `to be` |
| M12 | `codec/chat.ts`: live memory items added to the pool | S R11 "a live memory that holds the missing item is not used for it" (1) | `expected false to be true` |
| M13-refs-length | `format/schema.ts`: length not compared | S R2 "refs shorter than recs", "longer" (2) | `expected 'ok' to be 'damaged'` |
| M13-placeholder | `schema.ts`: non-null list accepted | S R2 "a list that is not null" (1) | same |
| M13-id-pattern | `schema.ts`: any string accepted | S R2 "ids of 15 characters" and others (5) | same |
| M13-v1-refs | `schema.ts`: `v: 1` with `refs` accepted | S R2 "v 1 with refs" (1) | same |
| M13-both-keys | `schema.ts`: both keys accepted | S R2 "v 2 with both" (1) | same |
| M14-known-lists | `schema.ts`: only three known lists | S R1 V3/V4, R2 accepted rows, G V3 (5) | `expected 'damaged' to be 'ok'` |
| M14-object-items | `schema.ts`: only object items | S R1 V3/V4, R2 accepted rows, G V4 (4) | same |
| M15 | `ui/bootText.ts`: one line for both kinds | `bootText` R9 "the memory of the alternative replies has a line of its own..." (1) | arrays `to deeply equal` |
| M16 | `codec/chat.ts`: `alt: []` from pool units | S R5 "pool units alone...", L R7 "only pool units are left" (2) | `to not have property "alt"` |
| M17 | `schema.ts`: no finite check | U, V, S R2, BD, R (7) | `expected 'ok' to be 'damaged'` |
| M18-no-limit | `schema.ts`: no depth limit | S R2 "513 deep", U, V, BD, R (9) | `expected 'ok' to be 'damaged'` |
| M18-limit-2000 | `schema.ts`: limit 2,000 | S R2 "513 deep", U, V, BD, R (5) | same |
| M19 | `schema.ts`: top level only | S R2 "not finite inside a nested list" (2) | same |
| M20 | `schema.ts`: recursive, depth checked after descent (checklist item 1) | S R2 "nested 20,000 deep is refused without an exception"; also U, V, BD, R (5) | `to not throw an error but 'RangeError...'`; in the other four the `RangeError` itself fails the test |
| M21 | `altMemory.ts`: one copy per id and record | S R4 (1) | `not to be ... Object.is equality` |
| M22 | `altMemory.ts`: last item wins | S R17 "resolve to nothing..." (2) | `expected 1 to be +0` |
| M23 | `altMemory.ts`: a resolved second list puts the store back | L R7 HypaV2 both cases, R both (4) | records `to deeply equal` |
| M24 | `schema.ts`: non-object store value accepted | S R2 "a store value that is a number" and others (4) | `expected 'ok' to be 'damaged'` |
| M25 | `schema.ts`: the old id pattern | S R2 16 MiB (1) | see above |
| M26 | `treeBytes.ts`: index not mapped to the Ref | L "a damaged record unit before the unit that cannot resolve does not shift the flag" (1) | flags `to deeply equal` |
| M27 | `altMemory.ts`: whole record through `toPlainJson` | S R4 "a record nested very deep outside its memory lists..." (1) | `to not throw ... 'CodecInputError...'` |

The plan also names R9 for M9. The R9 tests build their flags by hand, so they do not see `leavesOf`; R7, R8 and the boot cases kill it.

M3a to M23 messages for `leafFallback` kills are from the first round; the later edit to `openShared` only adds an earlier assertion, so those mutants were not rerun (M7 and M9 were).

## Commands and exit codes

Every vitest run went through `lightrun.mjs ... vitest run <files> --maxWorkers=2` from the worktree root.

| Command | Exit |
|---|---|
| `python -I mutants.py && python -I run.py M25` | script 0; vitest 1 (expected) |
| `python -I run.py` (baseline and 36 mutants) | script 0; baseline vitest 0 (794 passed, 9 skipped); each mutant 1 |
| `LIGHTRUN_WAIT_MIN=40 python -I run.py baseline2 M7 M8a M8b M9 M20 M25` | script 0; baseline vitest 0 (795 passed); each mutant 1 |
| Final unmutated run, default config: the 12 files named in the brief (`mut\final.log`) | 0: 12 files, 859 passed, 9 skipped |

## Not run

`pnpm check` (so types, including the R6 `@ts-expect-error` cases and the test edits, are unproven), build, full suite, `localeParity`, and the other test files that import the fixtures (run in the previous hand-back, before these edits; these edits touch no fixture).

## Open items (outside this task, not changed)

1. `format/assetRefKey.ts`, `STEM_RUN` (`/^(?:[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048])*$/`), has the same fault. `isHashStemRun` is used by `readStems` for the asset, inlay and legacy lists. The `node` probe threw `RangeError` at 16 MiB and answered at 1.5 MiB. It is older than PR 1. A list of that size means several hundred thousand assets or a hand-made file. Smallest fix: the same length check plus character checks per 43. Suggest a follow-up issue or a scope amendment.
2. `codec/assemble.ts` has `turns.push(...chunk.turns)`, also older than PR 1 and not in the alternatives path.

No amendment is required for this task.
