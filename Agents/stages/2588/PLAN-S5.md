STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #3110, plan r2 (after the grilling answers; base 6b06cec77)

## Summary

- **Stage A, the fence.** `Authority::check()` works out the fence on every call from the sync record and puts it in `CheckedTree`. The tree adapter carries it, and the 8 call sites use `fs.fence()`. `android_fence()` is deleted.
- The fence compares by **key**: the record holds the hash of the sync folder's tree, and the phone hashes the workspace root, its parents and each asked path. A missing `sync` row, a lost permission or a missing folder therefore opens nothing.
- **Stage B, the picks and the text.** Phones allow the same overlaps as PCs, with `overlap: true`. The warning gets the MC-17590 text on PCs and phones, as two keys. A permission bug that equal folders make reachable is fixed.
- **Stage C, Cancel (new in r2, MC-17591).** Cancel on the pick warning forgets the folder just chosen, on PCs and phones, only when the press started with status `none`.
- Stored formats do not change. PC Rust does not change. PC users see two changes: the new text and what Cancel does.
- About 130 production lines, 24 language lines and 320 test lines.
- One small question is open (Q3): a pick that is **refused** after "Choose another". It blocks nothing else.

## Requirements and scope

In scope: #3110, the part MC-17360 (scope cut) deferred. Specs are the product rulings MC-14393, MC-14395, MC-17364, MC-17521, MC-17590 and MC-17591.

| Relation of the workspace (W) to the sync folder (S) | Workspace pick, S exists | Sync pick, W exists | Tool calls in W |
|---|---|---|---|
| W equals S | refused `sync-folder` | **allowed (new)**, `overlap: true` | every call `sync-folder` |
| W inside S | refused `sync-folder` | **allowed (new)**, `overlap: true` | every call `sync-folder` |
| W around S | **allowed (new)** | **allowed (new)**, `overlap: true` | S is left out of lists and walks; a named path in S is `sync-folder` |
| no relation | allowed | allowed, `overlap: false` | as today |

"New" means new on phones. All rows match PCs.

Cancel on the "Check this folder" screen, PCs and phones alike, for any of its warnings (whole drive, overlap, downloads):

| Status at the start of the press | Cancel, Back or Escape on the warning | "Choose another", then the picker is cancelled |
|---|---|---|
| `none` | the folder just chosen is forgotten | the same |
| `bound` (set up or not) | as today: the new choice stays | as today |
| `unreadable` | as today: the new choice stays | as today |

Out of scope: any change to the sync record or the permission row, whole cards or drives (MC-17364), PC Rust code, the wording of `folderRefusedSyncFolder`, a mark on the workspace page, Cancel on the set-up form after Continue (it keeps the folder and "Finish set-up", as today).

## Approach and stages

One PR, three commits in this order. A is complete and safe alone. B must not ship before A.

### Stage A: the fence (picks still refuse)

1. **`sync_fence.rs`: a third `Fence` form, `Keyed { authority, volume, root, key }`.**
   - `covers()` answers yes when, for any prefix of the asked segments, `derive_key_hex(authority, volume, root + "/" + prefix) == key`. It ignores the `fold` argument, because the derivation folds by itself. This matters: `Policy::host().fold` is false on Android, so `Fence::Below` would let `sync/` past a fence on `Sync/`.
   - New `fence_of_tree(sync_key: Option<&str>, authority, tree_doc_id) -> FResult<Fence>`:
     - no key: `Open`;
     - the key of the root or of any parent of it equals `sync_key`: `Err(SyncFolder)`;
     - otherwise `Keyed`;
     - a tree id that does not split into volume and path: `Err(SyncFolder)` (honoured rows never have one; this is the safe side).
   - `Open`, `Below`, `fence_for` and `relation_at_pick` stay as they are. `walk.rs` and the write operations are not touched: they already ask `covers()` at every point.
2. **`authority.rs`: `check()` answers the fence.**
   - `Authority::new` takes the record path, which `build_authority` already has.
   - A private `sync_key()` reads the record. Only an Ok record that names a root gives a key (MC-14395). The read shares one small function in `record.rs` with `SyncState::bound_canon`.
   - `check()` reads the key in the same locked section as the store. A sync pick and a forget write the record under that lock, so a check sees the state before or after, never between. It does not need the record's own lock, because the record is replaced by a rename of a complete file.
   - Order as on PCs: consent, permission, root answers, then the fence.
   - `CheckedTree` gains `fence`.
3. **`saf_tree/folder_fs.rs`, `folder_write.rs`: the adapter carries the fence.** `SafFolderFs::new(tree, fence)` and `fence()`. `checked_read` and `checked_write` are its only two callers, and both pass the fence of the check. No tool call can be built without one.
4. **`commands.rs`: the 8 sites use `fs.fence()`**: list, walk, read_many, hash, write, move, delete, remove_temp. `android_fence()` and its comment go. `folder_check_root` needs no edit: `saf::check` now answers `sync-folder`, which the page already handles.

### Stage B: the picks and the text

5. **Workspace pick.** `check_pick` gets the rows without the `sync` rows. Then `fence_of_tree(sync_key, picked)` refuses equal and inside, before anything is taken. The present second `check_pick` run goes away.
6. **Sync pick.** `check_sync_pick` takes no rows, so rule 6 does not apply. `overlap` is true when any row that is not a `sync` row equals, contains or lies inside the picked tree; the comparison is the existing `nested`, moved into a small function. `pick_sync` answers its own enum, `SyncPicked { Cancelled, Picked { canon, label, overlap } }`, so the workspace pick's reply stays as it is.
7. **Permission bug with equal folders.** In `bind_locked`, "held" today means a row *of the same use* names the tree. With S equal to W, a sync pick takes the permission again, and if the store write then fails it releases it. The workspace loses access. Fix: held means **any** row names the tree and the permission is held with read and write (`names(rows, identity) && ...`).
8. **Reply and dead codes.** `phone_pick` passes `overlap` on. `PhonePickCode::Overlap`, `PhoneCode 'overlap'` and the key `workspaceOverlap` lose their last use and are removed. `phone_code` maps the now unreachable `PickRefusal::Overlap` to `Unusable`.
9. **The warning text (MC-17590): two keys.**
   - `syncFolder.folder.overlap`: "This folder overlaps a folder that a workspace or an assistant uses."
   - `syncFolder.folder.overlapTools` (new): "The app's folder tools can't use anything in the sync folder. If a workspace's or assistant's folder is the sync folder or is inside it, the tools stop working there."
   - The dialog draws one `<p>` for each entry of `warnings`. A line break inside one key would be lost in the `<p>`, so one key would need markup or CSS. Two keys need neither, and `SyncSetupDialog.svelte` stays as it is.
   - `PICK_WARNINGS` answers a list per flag, and `pickWarnings` flattens it. The order stays: whole drive, the two overlap paragraphs, downloads.
   - The words are the maintainer's: no rewording. The translator does the 7 other locales in the same PR, with `workspaceOverlap` removed there too.

### Stage C: Cancel undoes the choice (`flow.svelte.ts`)

10. **The start state decides.** `toSync` passes `status.state === 'none'`, read before the pick, to `pickFolder` as `undo`. It is never read again after a pick, because the pick itself makes the state `bound`.
11. **`pickFolder(undo)`** calls the existing `folder.forget()` in exactly two places, both only when `undo` is true:
    - the warning screen answers anything but Continue or "Choose another" (Cancel, Back, Escape);
    - the picker is cancelled **and** this press has already bound a folder that was turned down with "Choose another".

    A picker cancelled at the first try forgets nothing, because nothing was chosen. Then the press ends without a screen, as today, and the row reads the status again and shows "Choose a folder".
12. **`unreadable` is not `none`.** The person had a sync folder whose settings are damaged, and the folder just chosen can be that very folder. Forgetting it would break "never for a folder that was set before the press".
13. **When the forget fails** (`io`, or `busy`): the error goes up as from every other folder command, and `failed()` shows its existing text, "Couldn't save the folder choice. Try again." or the busy text. The folder stays chosen, and the row shows "Finish set-up", "Choose another folder" and "Forget this folder". This is what a failed "Forget this folder" does today. No retry and no new text. On a phone a failed record write also leaves the row and the permission as they were, so nothing is half forgotten.
14. **No native change.** On both platforms the forget clears the record only; a phone then drops the `sync` row and the permission, unless a workspace row names the same tree (step 7 and the existing `release_unnamed`). No file in the folder is touched. The next tool call in the workspace reads the record again and works.

### Why a key and not the row's path

The row gives a cheaper comparison, but leaves two states to design for. In one, the record names a folder that has no row, so the only safe answer is to refuse every workspace. In the other, a row is left over after a forget and fences a folder that is no longer the sync folder. The key has neither state, and matches PCs, where the record alone decides. Its cost is hashing: one short SHA-256 per path level for each entry of a walk or list, on phones with a sync folder. This was not measured; device row D9 does.

### What the person sees

| State | Tools | Screen |
|---|---|---|
| W around S | work, S is absent from lists | the warning at the sync pick; nothing at a workspace pick, as on PCs |
| W equal to or inside S, S chosen later | every call refused with "This is the folder the app syncs backups to; it cannot be used by tools. Nothing was done." | the warning says that the tools stop working there. The workspace page keeps showing its folder, as on PCs |
| Cancel on the warning, no sync folder before | work again at once | the row shows "Choose a folder" |
| Cancel on the warning, another sync folder before | fenced around the new one | the old folder does not come back (MC-17591); the row shows the state of the new one, as today |
| Workspace pick of S or inside it | - | `folderRefusedSyncFolder`, as today |
| Permission for S lost, or no `sync` row | still fenced: the record names S | Sync says access was lost; choosing the same folder again keeps the key |
| Record damaged, newer or unreadable | not fenced (MC-14395) | "This device's sync settings can't be read. Forget the folder, then choose it again." or the newer-version text |
| Another provider or an odd tree id | cannot be picked on either side | the existing texts |

### A sync pick that finishes while a tool call runs

- **Read:** the check after the body runs again. If W is now equal to or inside S, the answer is `sync-folder` and no data. If S now lies inside W, that one call may still contain entries of S; the next call is fenced. PCs do the same.
- **Write:** a change already started finishes. If W is now equal to or inside S, a file write is reported as not confirmed. A finished move or delete is reported as done, because it was (r1 said "not confirmed" for all; corrected). The next call is refused.
- No lock is added for this: at that moment the new sync folder has not been set up by this device yet.

## Expected files

| File | Change | Lines |
|---|---|---|
| `src-tauri/src/folder_fs/sync_fence.rs` | `Keyed`, `fence_of_tree`, header | +45 |
| `src-tauri/src/saf_tree/authority.rs` | record path, `sync_key`, fence in `check`, both picks, `held`, `SyncPicked` | +45 / -20 |
| `src-tauri/src/saf_tree/refuse.rs` | sync pick without rows, `nested` test for one row, header | +14 / -10 |
| `src-tauri/src/saf_tree/folder_fs.rs` | fence field and getter | +8 |
| `src-tauri/src/saf_tree/folder_write.rs` | one constructor call | 1 |
| `src-tauri/src/saf_tree/plugin.rs` | record path to `Authority::new`, reply type | 5 |
| `src-tauri/src/sync_folder/record.rs` | shared read of the bound canon | +6 |
| `src-tauri/src/sync_folder/pick.rs` | pass `overlap`, drop the `Overlap` code, header | +6 / -8 |
| `src-tauri/src/folder_fs/commands.rs` | 8 sites, `android_fence` removed | +8 / -14 |
| `src/ts/syncFolder/flow.svelte.ts` | stage C | +14 / -4 |
| `src/ts/syncFolder/texts.ts`, `setup.ts` | lists in `PICK_WARNINGS`, `overlap` out of the phone codes | +5 / -5 |
| `src/lang/en.ts` and 7 locales (translator) | `overlap` reworded, `overlapTools` added, `workspaceOverlap` removed | 3 each |
| Rust tests: `tests_authority.rs`, `tests_plugin.rs`, `tests_folder_write.rs`, `tests_read.rs`, `sync_fence_tests.rs`, `tests_folder_sink.rs` (constructor call) | below | about +230 |
| Page tests: `setup.svelte.test.ts`, `phonePress.svelte.test.ts`, `texts.test.ts`, `flow.svelte.test.ts` | below | about +90 |

`syncNative.ts`, `hostState.svelte.ts`, `SyncSetupDialog.svelte` and `DataSyncFolderRow.svelte` need no change.

## Invariants and compatibility

- I1. Every Android tool call takes its fence from the same check that let it in. There is no default `Open` in Android production code outside `fence_of_tree`.
- I2. The sync record alone says which folder is the sync folder, as on PCs. The key in it equals `derive_key` of the tree the pick bound, also after a re-pick in another spelling.
- I3. `derive_key_hex` is frozen (golden tests). If a new derivation is ever added, the fence must use the one the record's key was made with. State this at `Keyed`.
- I4. A permission is released only when no row of any use names its tree.
- I5. Lock order stays: authority lock, then the record. The fence adds no lock.
- I6. Record and row bytes are unchanged; no migration. Existing phones have no overlap, because both picks refused it.
- I7. PC native code: `fence_for`, `relation_at_pick`, `Below`, `SyncCtx::pick` and `SyncCtx::forget` are unchanged, and `sync_fence_tests.rs` passes with its existing tests unedited.
- I8. **What changes for PC users** (corrects r1): the overlap warning has the MC-17590 text, and Cancel follows MC-17591. Nothing else.
- I9. The forget after a pick runs only for a folder that this press chose, in a press that began with status `none`. State this at `pickFolder`.

## Acceptance scenarios

- **S1** S first, then a workspace pick: equal, inside and case variants are refused with nothing taken; around, a sibling, a shared name prefix and another volume are allowed.
- **S2** W first, then a sync pick: equal, inside and around are allowed with `overlap: true`; no relation gives false.
- **S3** After S1 and S2, all 8 commands and `folder_check_root` keep out of S, whichever was chosen first, and files beside S still work.
- **S4** S3 holds after an app restart, with the sync permission lost, and after the same folder is chosen again.
- **S5** S3 holds when the record names S and the store has no `sync` row.
- **S6** Letter case, in the request or on disk, does not open the fence.
- **S7** A folder above S cannot be moved or deleted by a tool, and a file cannot be moved into or out of S.
- **S8** Forgetting S, or choosing another S, frees the old folder on the next call.
- **S9** With S equal to W, no forget, re-pick or failed write of one takes the other's permission.
- **S10** An unreadable, newer, unknown or missing record counts as no sync folder (MC-14395).
- **S11** The warning at the sync pick has the two MC-17590 paragraphs, on PCs and phones.
- **S12** PCs behave as before, except S11 and S13.
- **S13** No sync folder at the start: Cancel on any pick warning, or "Choose another" and a cancelled picker, leaves no sync folder. PCs and phones.
- **S14** A sync folder existed at the start, or its settings were unreadable: neither of these forgets anything.
- **S15** A picker cancelled at the first try, Continue, and Cancel on the set-up form forget nothing.
- **S16** If the forget fails, the person sees a message and the folder stays chosen.

Device rows (emulator or Note 9, debug build, made-up data; the commands are called from the debug page's console):

| Row | Check |
|---|---|
| D1 | S inside W, S first: list, walk, read_many, hash, create, replace, move in, move out, delete, remove_temp; a file beside S works |
| D2 | S inside W, W first: the warning shows both paragraphs in full at phone width, in English and German; same calls |
| D3 | W inside S, S first: the pick is refused with its text |
| D4 | W inside S and W equal to S, W first: the warning shows; every call is refused; the files in S are byte-equal afterwards |
| D5 | D1 and D4 again after a force stop and restart |
| D6 | Sync permission released, then the same folder chosen again: fenced before and after |
| D7 | S renamed on disk to another letter case with W around it: still absent from the list |
| D8 | S equal to W: forget the workspace folder, Sync still opens; the reverse, the workspace still lists |
| D9 | Walk of about 5,000 small files with and without a bound sync folder: note both times and whether the answer was cut off |
| D10 | No sync folder, W exists, S equal to W, Cancel on the warning: the row shows "Choose a folder", W lists again without a restart, the files are byte-equal. The same with "Choose another" and Back in the system picker |

**CI does not compile Rust for Android** (`ci.yml` says so for the Android job), and the 8 sites are Android-only code. A debug APK build is therefore required before the PR opens.

## Required tests

Pre-fix base: `6b06cec77`. "R" is a regression reproducer, and every R is **DESIGNED, NOT DEMONSTRATED**. "G" is a compatibility guard that passes before and after. "N" guards new behaviour that the base has no form of; its evidence is the mutant that kills it. To run a Rust R on the base, apply only the test body: the rig there builds `Authority::new` without the record path. For the page R tests, the fake folder of `setup.svelte.test.ts` must first log `forget` and go back to `none`; this rig edit works on the base too.

| Id | Scenario | Class | Base and expected failure | Fixture |
|---|---|---|---|---|
| T1 | S1 | R | Around: base answers `Err(SyncFolder)`, expected a bound folder. Equal and inside pass before and after | `tests_authority` rig, record written by `SyncRecord` through the real `SyncState`. Replaces `saf_a_workspace_folder_and_the_sync_folder_never_overlap` |
| T2 | S2 | R | Base answers `Err(PhonePickCode::Overlap)`, expected `Picked { overlap: true }` | `tests_plugin` rig through `phone_pick` and `plugin::pick`, one case per relation plus an unrelated folder |
| T3 | S3 | R | A workspace row equal to or inside the bound S: base `check()` answers Ok, expected `Err(SyncFolder)` | `tests_authority`; rows and record as the picks write them |
| T4 | S4, S8 | N | - | Both orders of picks through the authority, then: a new `Authority` over the same files; the sync permission dropped; the folder picked again in another spelling (also asserts I2); forget; another S |
| T5 | S5 | N | - | `rig_bound_with_a_damaged_store` with no permission held, then the real `forget_all`, then a workspace pick around S and a walk |
| T6 | S3, S6, S7 | N | - | `tests_folder_write` and `tests_read` worlds whose check answers `fence_of_tree(key, ..)`. All 8 operations inside S, on S itself, and in a case variant: `sync-folder`, and no mutating call in the log. A move into S and out of S too. List and walk leave out S when it is listed as `sync` and the key was made from `Sync`. A sibling `Sync2` works |
| T7 | S7 | G | Tools move and delete files only | Same world: move and delete of a directory above S are refused with no mutating call |
| T8 | S3, S8, S13 | N | - | Real composition in `tests_plugin`: pick `primary:Notes`, `phone_pick` of `primary:Notes/d1`, `plugin::read` with `fs.fence()`: the walk answers `a.txt` and `d2/c.txt` only. Then `phone_pick` of `primary:Notes` itself: `sync-folder`. Then `phone_forget`: the same read answers every file |
| T9 | S9 | N | Not reachable on the base, whose pick refuses the overlap first | `tests_authority`, S equal to W: failed row write, failed record write, workspace forget, retain, sync forget, choosing another S, sweep, forget all. After each, the other one's permission is held and its folder opens |
| T10 | S10 | N | - | Producer's record edited as in `folder_sync_t36`: garbage, `v: 2`, unknown kind, null root, missing, a directory at the path. `check()` answers `Open` and a workspace pick of the folder is allowed, with the `sync` row still there |
| T11 | race | N | - | `checked_read` and `checked_write` with a check that changes to `sync-folder` during the body: the read gives no data; a file write answers `verified: false` |
| T12 | S6 | N | - | Unit test of `fence_of_tree` and `covers`: root, parent, child, sibling, name prefix, other volume, Hangul, both forms of the Greek sigma, no key, odd tree id |
| T13 | S3 | N | - | Source scan of `commands.rs`: 8 uses of `fs.fence()`, no `android_fence`, no `Fence::Open`. Host tests cannot run these Android-only lines |
| T14 | S11 | R | `pickWarnings` with `overlap: true` alone: base gives the one old sentence, expected the two MC-17590 paragraphs as literals | `texts.test.ts`. The `PICK_WARNINGS` checks there take the list form, and "the flags show their warnings" in `setup.svelte.test.ts` expects four entries, then two. The `overlap` row of the T22 table in `flow.svelte.test.ts` and the `PhonePickCode::Overlap` line in `tests_plugin.rs` go. `localeParity` passes |
| T15 | S12 | G | - | All existing tests of `sync_fence_tests.rs`, `tests_pick.rs` (its status row covers a PC pick then forget), `tests_record.rs` and `tests_refuse.rs`, unedited |
| T16 | S13 | R | Start `none`, one case per flag, Cancel on the warning: base calls are `pick`, expected `pick, forget`, with status `none` and no screen at the end | `setup.svelte.test.ts`; replaces "Cancel at a warning ends the press without looking into the folder" |
| T17 | S13 | R | Start `none`, a warned pick, "Choose another", picker cancelled: base calls are `pick, pick`, expected `pick, pick, forget` | `setup.svelte.test.ts` |
| T18 | S14 | G | - | `chooseFolder()` with start `bound` and set up, `bound` and not set up, and `unreadable`; each with Cancel on the warning and with "Choose another" and a cancelled picker: no `forget`, status `bound` |
| T19 | S15 | G | - | Start `none`: picker cancelled at once; Continue, then Cancel on the set-up form; "Choose another", an unwarned folder, then Cancel on the form: no `forget` |
| T20 | S16 | N | - | T16 with a `forget` that throws `SyncNativeError('io')`: a message with `folderText('io')`, one `forget` call, status still `bound`, no page cover left |
| T21 | S13 | R | The press of a phone: phone warning accepted, pick with `overlap: true`, Cancel: base calls are `pick`, expected `pick, forget` | `phonePress.svelte.test.ts`, its rig given a pick flag and a logged `forget` |

If Q3 is answered as recommended, add **T22** (S13, R): start `none`, a warned pick, "Choose another", then a pick that throws `app-data`. Base calls are `pick, pick`; expected `pick, pick, forget`, and the refusal text still shows.

## Mutants to kill

| Id | Mutant | Must fail |
|---|---|---|
| M1 | `check()` always answers `Fence::Open` | T3, T8 |
| M2 | `fence_of_tree` tests the root only, not its parents | T3 (inside), T12 |
| M3 | `covers` tests only the full path, not its prefixes | T6 (a file two levels inside S) |
| M4 | `covers` compares names exactly, without the fold | T6 (case variant), T12 |
| M5 | `sync_key()` needs a `sync` row or a held permission | T4, T5 |
| M6 | `sync_key()` keeps the key read at the start of the process | T4 (forget, another S) |
| M7 | The workspace pick leaves out the sync test | T1 (equal, inside) |
| M8 | The workspace pick still gives `check_pick` the `sync` rows | T1 (around), T10 |
| M9 | `overlap` is always false | T2 |
| M10 | `overlap` ignores one direction | T2 (one case per relation) |
| M11 | `held` asks for a row of the same use again | T9 (failed row write) |
| M12 | `checked_write` builds the adapter with `Open` | T6 (write world uses `fs.fence()`) |
| M13 | `checked_read` builds the adapter with `Open` | T8 |
| M14 | One of the 8 sites uses `Fence::Open` | T13 |
| M15 | A record that is not Ok gives a key or a refusal | T10 |
| M16 | Cancel on the warning does not forget | T16, T21 |
| M17 | A cancelled picker after "Choose another" does not forget | T17 |
| M18 | The start state is ignored: Cancel always forgets | T18 (`bound`) |
| M19 | `unreadable` counts as no sync folder for the undo | T18 (`unreadable`) |
| M20 | A picker cancelled at the first try forgets too | T19 |
| M21 | The error of the forget is swallowed | T20 |
| M22 | `pickWarnings` shows only the first paragraph of the overlap | T14 |

## Risks and trade-offs

- **Hashing cost** on large walks. A walk is cut off after 5 seconds, so a slow debug build could show a shorter list. If D9 shows a real difference, the fix is to remember the hashes of parent folders within one call; the design does not change.
- **An app closed while the warning or the second picker is open** leaves the folder chosen; the row then shows "Finish set-up" and "Forget this folder". Undoing that would need a stored mark. Known limitation.
- **The text after a failed forget** ("Couldn't save the folder choice. Try again.") does not say that the folder is still chosen; the row under it does. It needs the settings write to fail right after one that worked. Known limitation, the same as today's Forget.
- **An unreadable start:** after "Choose another folder" and Cancel, the new choice stays, as today.
- **An older app version over a store with an overlap** has no fence. Android does not install an older version over a newer one, so this needs an uninstall. Known limitation.
- **A folder renamed on disk** to a really different name is no longer the sync folder for the app; Sync says so. PCs do the same. Known limitation.
- **Letter case on a case-sensitive card:** a second folder `sync` beside `Sync` is fenced too. Safe side; the picks already treat them as one.
- **An unreadable record opens the fence** (MC-14395), while the warning's text states the normal case. Known limitation.
- **`folderRefusedSyncFolder`** says "overlaps", though a folder around the sync folder is now allowed. PCs already show this text for the same rule, and the refused picks do overlap. Left as it is.
- **Rows of an unknown future `use`** no longer refuse a sync pick; they count as an overlap and show the warning. A workspace pick still refuses them.

## Finding dispositions

Items of `grill-r1.md`:

| Item | Disposition |
|---|---|
| 1. Cancel does not cancel the choice | ADDRESSED. MC-17591; steps 10 to 14, S13 to S16, T16 to T21, M16 to M21, D10. Its one part no ruling settles is Q3 |
| 2. The warning does not say that the tools stop working | ADDRESSED. The second paragraph of MC-17590 says it; step 9, T14 |
| 3. The text was wrong for PCs (tools of other programs, an assistant's folder) | ADDRESSED. MC-17590 says "the app's folder tools" and names an assistant's folder; one text for both platforms. "PC behaviour does not change" is corrected in the Summary, I7, I8 and S12 |
| 4. No mark on the workspace page | ADDRESSED, no change needed: MC-14393 settles the refusal, PCs show no mark either, and item 2's text gives the notice at the pick |
| 5. An unreadable sync record | ADDRESSED, no change needed: MC-14395 is a product ruling and names no platform. r1's Q2 is closed and removed; S10, T10 and M15 hold it |

Corrected in r1 without a finding: the report of a finished move or delete during a sync pick (see the race section), and S7's file moves are now named under T6.

## Premises

All premises that were REOPENED in part are now closed.

| Premise | Status | Source |
|---|---|---|
| The record is written as a complete temp file, then renamed over the old one | REOPENED, closed: the body of the helper was read for both builds | `folder_fs/held_file.rs`, `write_durable`; `record.rs`, `write_record` |
| All 8 sites pass `android_fence()`, which is `Open`; `folder_check_root` has no fence | REOPENED | `folder_fs/commands.rs` |
| `covers()` is asked by list, walk, read_many and hash, at the named path and at each listed or walked entry, and by all four write operations | REOPENED | `walk.rs`, `saf_tree/folder_write.rs` |
| Tools move and delete files only | REOPENED | `move_op`, `delete_op` |
| The key is a hash of authority, volume and folded path, and is frozen | REOPENED | `saf_tree/key.rs` |
| The pick reuses a row's key only for the same tree, else derives it | REOPENED | `bind_locked`, `pick_sync` |
| Sync pick and forget write the record under the authority lock; a failed record write leaves the store as it is | REOPENED | `authority.rs`, `pick_sync`, `forget_sync` |
| `check()` runs before and after each body; only a file write is downgraded by the second check | REOPENED | `checked_read`, `checked_write` |
| A failed store write releases a permission another use's row names | REOPENED, by reading; T9 with M11 must show it | `bind_locked` |
| PC rules for both picks and each call, an assistant's folder included | REOPENED | `sync_fence.rs`, `commands.rs` (`address`), `sync_folder/pick.rs` |
| A pick is saved before the warning shows, on both platforms, and Cancel forgets nothing today | REOPENED | `SyncCtx::pick`, `pick_sync`, `flow.svelte.ts` (`pickFolder`, `toSync`) |
| Forget clears the record's folder and its entries, and touches no file in the folder | REOPENED | `record.rs` (`forget`), `authority.rs` (`forget_sync`) |
| Cancel, Back and Escape on the warning all answer `cancel`; the dialog leaving the page for another alert answers nothing | REOPENED | `SyncSetupDialog.svelte`, `SyncHost.svelte`, `PatternDialog.svelte` |
| Only one press runs at a time, and the row reads the status again after it | REOPENED | `createSyncFlow`, `DataSyncFolderRow.svelte` |
| A press reaches a pick only from `none`, `bound` or `unreadable`; a newer record ends it first | REOPENED | `toSync`, `STATUS_TEXTS` |
| One `<p>` per warning; no CSS keeps line breaks there | REOPENED | `SyncSetupDialog.svelte`, `sync-folder.css` |
| MC-14393, 14395, 17360, 17364, 17521, 17590, 17591 say what this plan cites | REOPENED | `Maintainer-Context.md`, `Agents/mc/` |
| CI compiles no Rust for Android | REOPENED | comment in `.github/workflows/ci.yml` |
| Storage providers other than the device's own cannot be picked | REOPENED | `refuse.rs` |
| `Policy::host().fold` is true only on Windows and macOS | REOPENED | `folder_fs/roots.rs`, `Policy::host` |
| The page handles `sync-folder` from the root check, and the model sees the quoted refusal | REOPENED | `folderGate.ts`, `folderApproval.ts` (`FOLDER_SYNC_FOLDER_TEXT`) |

## Open items

**Q3. A refused pick after "Choose another" (product question; proposed Kind: product ruling).** You have no sync folder, choose folder A, read the warning and press "Choose another". The next folder is refused, for example because it holds the app's own data. The app says so and the press ends. Folder A, which you turned down, is still the sync folder. MC-17591 covers a cancelled picker, not a refused folder.

- **Recommended:** treat it as Cancel too: forget A, then show the refusal. About 4 more lines, and T22.
- Leave it as today: A stays chosen, and the row shows "Finish set-up" and "Forget this folder".

Stage C works with either answer, so work can start now.

r1's Q1 is answered by MC-17590 and its Q2 is settled by MC-14395.

**For the Orchestrator**

- No change to the stored record or the permission row is needed.
- The size is well above the ticket's 240 lines, mostly tests; stage C adds about 14 production lines.
- Artifacts: this file only. No build, test or git write was run.


# Implementation checklist after Gate 1 ([EDITORIAL], g1-r1.md). Overrides plan-r2.md.
1. T5: use a nested sync folder (`primary:Notes/d1`), not `primary:RisuSync`. Assert that the store has no `sync` row before the workspace pick around it, then pick and walk.
2. I4 reads: "A failed pick gives back only a permission this pick took and that was not held before; every other release happens only when no row of any use names the tree." The behaviour of plan step 7 stays; use this wording in comments.
3. T4 also asserts that choosing the same sync folder again answers `overlap: false`. New mutant M23: `overlap` counts `sync` rows -> T4 fails.
4. `Keyed` joins the root's and the asked names as parts, never `root + "/" + prefix`, so that an empty root path gives `sync` and not `/sync`. One more row in T12.
5. Bring these comments up to date: `texts.ts` above `PhoneCode`; the header of `sync_folder/pick.rs`; rule 6 and `check_sync_pick` in `refuse.rs`; `bind_locked` in `authority.rs`.
6. MC-17592 (maintainer): Q3 is answered as recommended, so T22 applies.
