[EDITORIAL]

# Gate 1, round 1, #3110, plan-r2.md (base 6b06cec77)

## Summary

- The mechanism holds against the source. I found no order of choosing, restart, lost permission or letter case in which one of the 8 commands reaches the sync folder, apart from what MC-14395 and the plan's race section already state.
- The Cancel path cannot forget a folder that was set before the press, and it cannot run during a Sync.
- Two EDITORIAL findings: a test fixture that cannot be built as written (T5), and an invariant that is worded too strongly (I4). Both can become implementation checklist items; the plan need not be rewritten.
- No SUBSTANTIVE finding. The three questions of the core rule are all no.
- This is a source reading only. Nothing was built or run, as the brief orders. All "R" tests stay DESIGNED, NOT DEMONSTRATED until the implementation shows them failing on the base.

## Findings

### F1. EDITORIAL, fix-in-this-PR: T5 cannot be built from the fixture it names

- T5 says: `rig_bound_with_a_damaged_store`, the real `forget_all`, "then a workspace pick around S and a walk".
- That fixture binds `SYNC_DOC = "primary:RisuSync"` (`saf_tree/tests_plugin.rs`). The only folder around it is `primary:`, and `refuse.rs` rule 3 refuses that as `drive-root` before any fence is asked. The walk half can never run.
- Steps, likelihood, loss: no user is affected. The risk is that the coder swaps in a case that does not test S5 (record names S, no `sync` row, workspace **around** S).
- Correction: give the fixture a nested sync folder. `primary:Notes/d1` fits, because the fake tree under `primary:Notes` already has `a.txt`, `d1/b.txt` and `d2/c.txt`. T5 must also assert that the store has no `sync` row before the workspace pick; otherwise it does not show S5 and does not kill M5.

### F2. EDITORIAL, fix-in-this-PR: I4 is false in one case

- I4 says: "A permission is released only when no row of any use names its tree."
- After step 7, `held` still needs the permission to be held. If W has a row but its permission is lost, a sync pick of the same folder takes the permission. If the store write then fails, `bind_locked` releases it, although W's row names the tree.
- Steps: lost permission on W, then the same folder chosen for Sync, then a failed settings write. Likelihood: very rare (two unrelated failures). Loss: none, W is back where it was before the pick.
- The behavior is fine; the sentence is not, and it would be copied into the `authority.rs` header.
- Correction: "A failed pick gives back only a permission this pick took and that was not held before; every other release happens only when no row of any use names the tree." Or make I4 true as written by replacing the failure release with `release_unnamed([identity], rows)`. If that is done, check `saf_authority_pick_store_write_failure_refuses` and restate M11.

## Maintainer questions

None from this review. Q3 is already being asked (brief, line 7).

## Non-blocking improvements

1. **Choosing the same sync folder again must answer `overlap: false`.** Step 6 says so (rows that are not `sync`), but no test or mutant holds it. T2 has only "an unrelated folder" and T4 asserts only the key. A coder who counts the old `sync` row would show the overlap warning on every re-choice after lost access, which is normal use. Benefit: one assertion in T4, one mutant ("`overlap` counts `sync` rows"). No cost to the user.
2. **Join the root and the asked names as parts, not as `root + "/" + prefix`.** With an empty root path the join gives `/sync`, not `sync`, and the fence would be open. It is unreachable today: `drive-root` has been refused since the first version of `refuse.rs` (720d2df57). `honours()` would accept such a row, though. One line, plus one row in T12.
3. **Comments that go stale and are not all in the file table:** `texts.ts` above `PhoneCode` ("a pick's two"); `pick.rs` header ("the same shape with every flag false"); `refuse.rs` rule 6 and the `check_sync_pick` comment; `authority.rs` on `bind_locked` ("unless a row of `use_` for this very tree already holds it").

## Simpler path

None found.

- Comparing by the row's path with `Fence::Below` and folding on would avoid the hashing, but it brings back the two states the plan names (record without row, row without record). I checked that both can occur: `forget_all_keeping` with no held permission leaves the first, and a failed rewrite in `forget_sync` leaves the second.
- Stage C is already the smallest form: one flag and two calls of an existing command.

## Evidence (source read at 6b06cec77; only `Agents/mc/syncover.md` is untracked)

### The record's key equals the derived key of the bound tree

| Path that writes the key | Result |
|---|---|
| New tree | `bind_locked` uses `derive_key` |
| Same tree again | `find_tree` matches the exact id and reuses the row's key, which an earlier `bind_locked` or `forget_all_keeping` wrote |
| Same folder, other spelling | no exact match, so it derives. The fold gives the same key and the row is replaced in place |
| Row rebuilt by `forget_all_keeping` | it is called with no rows, so `held_tree` picks a tree **by its derived key**. Equal by construction |
| Old rows | `key.rs` has had one derivation, pinned by the golden tests |

- The record's canon is `canon(&bound.key)` in the same section, and `decode_root` refuses a malformed `saf` key.
- The fence hashes W's tree id, not W's stored key, so an odd stored key on a workspace row does not matter.
- A tree id with doubled or trailing slashes would hash differently from its parts. I found no way for the system picker to produce one, so this is not a finding.

### Callers of `covers()`

| Command | Where the fence is asked |
|---|---|
| list | the asked folder before anything is opened, and each child |
| walk | the prefix, and each entry before it is listed or entered |
| read_many | each path, before it is resolved |
| hash | the path, before it is resolved |
| write (create, replace) | the full path in `target()`, before `resolve_ancestor` and `make_dirs`. Parents inside S are never created |
| move | both ends, before the first hash |
| delete | `target()`; files only |
| remove_temp | folder plus temp name; it makes no tree call |

- `Policy::host().fold` is false on Android, so `Keyed` must fold by itself. The plan says so, and M4 tests it.
- Second line of defence: `lstat_at` finds a name only by exact comparison with the listing. A spelling the frozen fold does not cover is not found; it does not slip through.
- A folder above S cannot be moved or deleted: `move_op` and `delete_op` hash a file first.
- No other production code builds `SafFolderFs`. `checked_read` and `checked_write` are the only two.

### Check order, and what the page does

- `folderRootCheck` maps `sync-folder` to its own refusal. The load reconcile drops a binding only on `not-consented`, so a fenced workspace keeps its folder.
- Undo: `resolveHeld` stops when the root check is not ok. A pending entry inside a sync folder chosen later reads as `blocked` and becomes `done`; its copy is kept. PCs do the same.
- The pick writes the record under the authority lock, and `check()` would read it under that lock. `write_durable` renames a complete, synced temp file, so reading without the record's own lock is sound.

### When permissions are taken and released, with S equal to W

- `release_unnamed`, the sweep, `retain`, workspace `forget`, `forget_sync` and both branches of `forget_all_keeping` compare against rows of every use. Each keeps the other side's permission.
- The one path that does not is the failure release in `bind_locked`. Step 7 fixes it for a permission that is held.
- A failed record write in `forget_sync` returns before any row changes, as step 13 says.

### The forget in the Cancel path

- `toSync` reads the status before the pick. `none` comes only from a missing record or an Ok record with no root; a read failure is `unreadable`, and a newer or unknown record ends the press first.
- `hostState.running` allows one press at a time. `toSync` returns on `status.running`, and the native forget answers `busy` during a run.
- `openScreen` answers `cancel` only from the person or from another screen of the same press; nothing in `pickFolder` opens one over the warning.
- After "Choose another" twice, A's row goes when B is bound; a spare row that could not be removed goes with the forget, which drops all `sync` rows.
- `DataSyncFolderRow` reads the status again after every press.

### Tests and mutants

- Base failures checked against today's code: T1 (around), T2, T3, T14, T16, T17 and T21 would fail as described.
- T8 matches the fake tree. T13 is needed: the 8 lines are Android-only, and `commands.rs` has no other `Fence::Open`.
- M1 to M22: each named test would fail on its mutant. For M5, T4 does so already; T5 does so once F1 is corrected.
- `tests_refuse.rs` calls only `check_pick`, so it can stay unedited although `check_sync_pick` changes.

### Rulings

- MC-14393, MC-14395, MC-17364, MC-17521, MC-17590 and MC-17591 say what the plan cites. Both warning texts match MC-17590 word for word.
- MC-17360 is a scope cut and was not used as a criterion.
- Known limitations in the plan (record damaged, renamed folder, app closed while the warning is open, one call in flight during a pick) are covered by a ruling or are rare, and need no change.

### Not checked

- Anything that needs a build or a device: hashing cost (D9), the picker's real behaviour, the debug APK build the plan requires.
- The Kotlin plugin source.

## Artifacts

This file only.
