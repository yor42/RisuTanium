[EDITORIAL]

# Gate 2, round 1, #3110

Commit read: `91c76275e6315d949c1657b953622ecb69ac8bf7` (branch claude/syncover, tree clean), against `ad76e2ef8`.

## Summary

- I could not falsify any of the three contracts. No order of choosing, restart, lost or renewed permission, or letter case let one of the 8 Android commands into the sync folder, beyond what MC-14395 and the plan's race section state.
- The three questions of the core rule are all no: no saved data at risk, nothing opened to an outsider, no stuck app.
- One EDITORIAL finding: one word in the Spanish text. No SUBSTANTIVE finding, no Maintainer question.
- Two test gaps are listed as non-blocking. The code is right in both cases.
- Device rows D1 to D10 have not been run, so nothing here is proof for a real phone.

## Findings

### F1. EDITORIAL, fix-in-this-PR: the Spanish text uses another word for "app" than its neighbours

- `src/lang/es.ts`, `syncFolder.folder.overlapTools`: "Las herramientas de carpeta de **la app** no pueden usar nada...".
- The rest of the `syncFolder` block says "la aplicación" (25 times) or "tu aplicación" (22 times). This is its only "la app".
- `pageReach` ("La aplicación guarda las descargas...") can show in the same dialog, one paragraph below, on a PC.
- Rule: ui-copy review question 6 (one term across the touched area). Nothing is lost for the reader.
- Correction: "de la aplicación". No new review is needed; check that one line.

## The two choices of coder 2

1. **Any error of the pick after "Choose another" forgets the turned-down folder: ACCEPTED.** The reason of MC-17592 is that the person turned the folder down, and that holds for a failed save as well as for a refusal. It runs only when the press began with `none` and a folder was turned down in it, so it cannot reach an older folder.
2. **A failing forget replaces the refusal text: ACCEPTED.** It takes a refused second folder and a failed settings write in one press, which is very rare. The first folder stays chosen, the message says that the folder choice could not be saved, and the row shows "Finish set-up" and "Forget this folder". The person loses only the reason for the refusal, and gets it again on the next try.

## Non-blocking improvements

- **Cancel at a second warning has no test.** Steps: no sync folder, a warned folder, "Choose another", a second warned folder, Cancel. The code forgets it, which is right. My mutant `if (undo && !turnedDown)` on that branch passed all 129 tests. This is normal use, so one more test case is worth it. No cost to the user.
- **Choice 2 above has no test**, as coder 2 says. My mutant that swallows the forget's error there also passed all 129 tests.

## Checklist against the diff

| Item | Result |
|---|---|
| Steps 1 to 4, the fence | Done. `Authority::check` is the only producer of `CheckedTree` in production code. `checked_read` and `checked_write` are the only builders of the adapter, and both pass the fence of the check. All 8 sites use `fs.fence()`. `android_fence` is gone |
| Steps 5 to 8, the picks | Done. The workspace pick leaves out `sync` rows and then asks `fence_of_tree` before anything is taken. The sync pick reports `overlap` |
| Step 9, the text | Done. English equals MC-17590 word for word, as two paragraphs |
| Steps 10 to 14, Cancel | Done. `status.state === 'none'` is read before the pick |
| After Gate 1, 1: T5 nested, asserts no `sync` row | Done |
| 2: wording of I4 | Done, in the `bind_locked` comment; true against the code |
| 3: chosen again gives `overlap: false`, M23 | Done |
| 4: names joined as parts, `primary:` root row | Done |
| 5: comments | Done, all four places |
| 6: T22 | Done |

## What I tried to break

**The fence**
- The record alone decides. `sync_key()` asks for no row and no permission, and it is read on every check under the lock that the sync pick and forget hold while they write the record.
- The record's key is always the derived key of the bound tree, also for another spelling of the same folder. The fence hashes the workspace's tree id and not its stored key.
- `covers()` is asked before any tree call for the named path, and again for each listed or walked entry. A move asks for both ends. A create asks before any parent folder is made.
- `Policy::host().fold` is false on Android. `Keyed` ignores it and folds by itself. A spelling that this fold does not cover is not found either, because names resolve only by exact match with the listing.
- A folder above the sync folder cannot be moved or deleted: both operations first need a file that hashes.
- Root equal to or inside the sync folder is refused in `check()`, so `folder_check_root` answers `sync-folder` too. The page already handles that code.
- A sync pick during a running call: the second check refuses a read, and a file write is reported as not confirmed.

**Permissions**
- Sync folder equal to workspace folder: `release_unnamed`, the sweep, `retain`, both forgets and "forget all" compare with rows of every use. The one release that did not (a failed row write in `bind_locked`) now counts a row of any use as holding the permission.
- A failed record write restores the old rows, then releases only what no row names.
- Another spelling of one folder is another permission, and it is handled by its exact identity.

**The forget in Cancel**
- `none` comes only from a missing record or a readable one with no folder. Unreadable and newer records have their own states.
- `undo` is a parameter fixed before the first pick. One press runs at a time, and a running Sync ends the press earlier.
- A picker cancelled or refused at the first try forgets nothing. Continue, and Cancel on the set-up form, keep the folder.

**PCs**
- `fence_for`, `relation_at_pick`, `Below`, `SyncCtx::pick` and `SyncCtx::forget` have no edit. `bound_canon` gives the same answers through the shared function.
- `tests_pick.rs`, `tests_record.rs` and `tests_refuse.rs` have no edit, and `sync_fence_tests.rs` has only additions. No PC guard was weakened.
- PC users see only the new text and the new Cancel.

**Stored bytes**
- No encoder, decoder or key derivation is in the diff. Record and row formats are unchanged.

**Translations**
- All 7 locales have both texts with the full meaning: which folders overlap; the tools can use nothing in the sync folder; they stop working in a folder that is it or lies inside it. No warning was added or dropped.
- The words for workspace, assistant and sync folder are the established ones, apart from F1. `workspaceOverlap` is gone everywhere.
- CRLF is kept: in all 8 files the CR count equals the line count.

**Comments and commit messages**
- True against the source, and without history. No comment that still says a phone refuses the overlap was found.

**Changed existing tests**
- The replaced overlap test keeps its refusals for equal, inside and another letter case, and turns only the ruled cases into allowed ones.

## Evidence

Executed by me on this snapshot:

| Run | Result |
|---|---|
| Existing Rust test program (`alib-6d67d34f6b02be41.exe`), filters `saf_tree folder_sync sync_folder folder_fs` | 1345 passed, 0 failed, 4 ignored |
| vitest, `src/ts/syncFolder` and `localeParity.test.ts` | 14 files, 392 passed |
| New page tests over base `flow`, `texts`, `setup` and locales (scratch copy) | 11 failed, 118 passed. T14, T16 (three), T17, T20, T21 and T22 are among the failures |
| The same tests over the changed source (scratch copy) | 129 passed |
| My mutant: the forget is not awaited and its error is dropped | killed by "a forget that fails says so and leaves the folder chosen" |
| My mutants: second-warning Cancel; swallowed forget error after a refusal | both survive, see above |

Read, not executed:
- Coder 1's logs for the base run and for M1, M5 (both), M11, M14 and M23. The failing tests named there are the ones the plan wants. I could not build Rust, so the Rust reproducers and mutants rest on those logs.
- The APK log: the debug build of `c38b90f92` for aarch64 ended with exit 0. `src-tauri` has no difference between that commit and the one reviewed. So the 8 Android-only lines compile. The build tree was marked dirty and had the `measure` feature on.

Not checked: device rows, the cost of hashing on a large walk (D9), the type check and the full tests (CI runs them), and the Kotlin source.

MC-17360 is a scope cut and was not used as a criterion.

## Artifacts

`C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncover/scratch-g2`: a copy of the sources, `g2-mut.py` and the logs `clean`, `base` and `g2a` to `g2c`. The `node_modules` junction there was removed without touching its target. Nothing was written in the repository.
