[EDITORIAL]

# Gate 1, round 2, #3096: what a phone's upload contains

Snapshot: worktree syncsaf2 at 287bf9dee. The only untracked file is `Agents/mc/syncsaf2.md`; no source is changed.
Plan read: `reports/plan-r2.md`, with `plan-r1-r2.diff`.

## Summary
The revision closes F1, F2, F3 and the maintainer question of round 1. I ran the new sequences on the extended prototype, and they behave as the plan says. No danger to saved data turned up.

Two small corrections remain. Neither needs another review round.

| # | Finding | Label | Class |
|---|---|---|---|
| E1 | The new start sentence is not true for two kinds of listed parts | EDITORIAL | fix-in-this-PR |
| E2 | T27's named fixture can't build its scenario | EDITORIAL | fix-in-this-PR |

## Findings

### E1. EDITORIAL, fix-in-this-PR: "other devices also lose these parts" is false for workspace files and for the asset and inlay lists
- **Draft:** "If you open it anyway and use a sync folder, other devices also lose these parts after the next sync."
- **How a user gets there:** a workspace file, or a character's asset or inlay list, is damaged; the app starts and asks. Rare.
- **What is lost:** nothing. The sentence warns of a loss that doesn't happen, so the person may choose "Stop" without need.

| Listed part | Do other devices lose it? | Basis |
|---|---|---|
| Task preset | yes | round 1, `leafFallback.ts` |
| Alternative replies, and their memory | yes | round 1, `leafFallback.ts` |
| Chat core or messages | yes, an error message takes their place | read in `leafFallback.ts`, not run |
| Character main data, lorebook, scripts | yes | run: the good unit is no longer in the next build |
| Workspace file | **no** | run, see below |
| "Alternate first messages" (`al`) | **no** | run: the next save writes the same unit again |
| "Inlay list" (`il`) | **no** | same rule in `leafFallback.ts`; the fixture has no such unit, so not run |

- **Workspace file, run:** the next save keeps the file's Ref. A build without a sync table stops with `store-damaged`, so nothing is uploaded. A build with the table still names the good object, and nothing is left out.
- **Closure:** write "other devices **can** also lose these parts after the next sync". That fits MC-17343 and uses the wording of MC-17342. Hiding the paragraph when only such parts are listed would also do, but is not needed.
- **Without a sync folder** the sentence is not wrong: it says "and use a sync folder".

### E2. EDITORIAL, fix-in-this-PR: T27 needs the PC to take the phone's sync first
- T27 names `runWorld` and `advanceB`. After the phone has uploaded, `advanceB` alone throws: "Expected a published push, got stopped not-fast-forward / ahead". PC B still stands on its own older sync.
- **User effect:** none. The coder would hit an error that the plan doesn't explain.
- **Closure:** one line in T27: B first takes the phone's sync through a helper in `phoneWorld.ts`, then edits. My scratch test does this with the real `pullRun` over B's store (`pullOnB` in `keys.scratch.test.ts`).
- T4 needs the same helper. So does any T15 or T23 case in which B uploads after the phone did.
- Do not replace the setup with a folder that has the empty key from the start. That variant works with the change but fails on the base, so T27 would no longer be a guard that passes before and after.

## Round 1 findings

| Round 1 | Result | Checked by |
|---|---|---|
| F1 (closure 2) | Closed. A4, T17, section B and the known limitation agree with each other and with the run | run |
| F2 | Closed. `texts.test.ts` needs exactly the one row | run |
| F3 | Closed. M24 changes the root's byte count, and T2's check sees it | run |
| Q1 | Closed by MC-17343, apart from the wording in E1 | source and run |

No finding was rebutted. Dropping the key's name from the `keys-locked` text is fine; it was only a suggestion.

## The four points of the brief
- **(a) T17 (a) holds.** Live key, Sync, key dies, PC uploads, Sync: `diverged`. Choosing the folder's data gives `pulled` with 0 handler calls. The committed settings hold the folder's key, and the next Sync is `unchanged`.
- **T17 (b) holds.** Question 1 names the key once. Cancel gives `declined`, and the folder's roots and objects are the same as before.
- **(b) T27 gives no question.** The phone uploads with the dead key, B takes that sync and edits, and the phone's Sync is `pulled` with 0 handler calls. The dead envelope is kept, and the next Sync is `unchanged`. The base also gives `pulled`, so class G is right.
- **(c) Not true for every kind.** See E1.
- **(d) No other existing test pins what S1 and S3 change, among those run.** I applied the stop code, its texts, the start sentence and the prototype to a copy of the repository. Only `texts.test.ts` and `localeParity` turned red because of the change. With the one planned row, `texts.test.ts` is green. `localeParity` is red for all 7 languages until S4, as planned. The existing `bootText` tests stay green.

## New and changed rows

| Row | Result |
|---|---|
| Section B `standing()`, C, D, A4, A4b | true, run |
| E (items dropped at the start question ask nothing) | true, by source |
| A10, T28, M26 | sound. T28 fails on the base because no paragraph names the sync folder. Adjust its literal text to E1 |
| T2 with M24 | works: the count is 81917 and equals the sum. Under M24 it is 81920, against a sum of 81917 |
| T17 with M25 | works: under M25 the handler is called 3 times in (a) |
| T17 as class N | right: on the base the phone uploads its envelope first, so the sequence can't be built there |

I found no contradiction between the changed and the unchanged parts.

## Maintainer questions
None.

## Simpler path (advisory)
None found. Closure 2 for F1 keeps `standing()` free of a special comparison, and the start sentence needs no new state.

## Evidence
**Executed, prototype by transform at test time, made-up keys.** The tests record results and assert little. The vault and both question handlers are doubles; the real `folderKeys.ts` adapter does not exist yet. The base-settings check of question 1 was not prototyped.

| Case | Prototype | Mutant | Base |
|---|---|---|---|
| T17 (a) | `unchanged`, `diverged`, `pulled`, 0 calls, `unchanged` | M25: 3 calls | can't be set up |
| T17 (b), Cancel | 1 call, `declined`, folder the same | M25: 2 calls, uploads | can't be set up |
| T17 (b), continue | 1 call, `pushed`, `unchanged` | - | can't be set up |
| T27 | `pulled`, 0 calls, `unchanged` | - | `pulled`, 0 calls, `unchanged` |
| T2 | 81917 = sum, no envelope in any object | M24: 81920, sum 81917 | an envelope in 1 object |

**Executed, repository copy with the S1 and S3 edits:**
- Run 1: all tests of `drive/sync`, `syncFolder`, `lib/SyncFolder` and `lang`; the store2 boot, `leafFallback`, `productionBootUi` and `recoveryController` tests; `BootScreen`, `productName`, `serviceKeyScan`; the `bootstrap` tests. 150 files: 145 passed, 5 failed. The failures are `texts`, `localeParity` and three `bootstrap` files.
- The three `bootstrap` files did not load. The logged import error names a fixture under `src-tauri/tests` that my copy lacked.
- Run 2, with those fixtures and the planned `texts` row: `bootstrap`, `texts` and other tests that reach the start question. 41 files, 565 tests, all passed.
- Both runs logged a Vitest teardown error ("Closing rpc while onUserConsoleLog was pending"). The first run attributes it to `bootstrap.characterIds.test.ts`. No test failed from it. I did not check whether it also comes without the edits.
- Damaged parts, through the real start and the next save: workspace file, `al`, main data, lorebook, scripts.

**Read in source:** `leafFallback`, `treeBytes`, `bootDispatch`, `bootText`, `exportClosure`, `rows`, `portable`, `syncPush`, `syncRun`, parts of `syncPull` and `syncDiff`, `texts`, `texts.test.ts`, `bootText.test.ts`, `syncNativeFake`.

**Not run:** the type check (`pnpm` was excluded by the brief), the remaining test files, any device.

## Artifacts
All in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf2/scratch/g1r2/`:
- `vitest.config.mts`, `keys.scratch.test.ts`, `run.sh`, `copyrun.sh`, `apply.mjs`
- `out.txt`, `run-*.log`, `copy.log`, `copy2.log`, `cache/`
- `repo/`: the edited copy, about 250 MB, with `src/ts/storage/tests/store2/g1r2ws.test.ts`. It can be deleted; its link to `node_modules` is already removed.

Nothing in the repository was written.
