[EDITORIAL]

# Gate 2, round 1: #3107 (PR #3117), how a phone reaches the sync folder

Commit read: `42aac6dcac9ff460c79501208ae2dd23b35b4cc3` (worktree clean). It was the same at the end. Base: merge-base `dd4b7129e`.

## Summary
- No substantive finding. I found no way to lose saved data, leak a key or path, let an outsider reach the sync folder, or hang the app.
- Two editorial findings: the PR text (E1) and one module comment (E2). Neither needs a new gate; check the changed words only.
- T7, T27, T28, T40 and T44 all fail without the fix, for the intended reason. I ran each myself.
- 30 mutants, reproducers included: 23 killed, 7 survived. Every survivor is harmless (table below).
- **Not proven by anything run so far:** the real Android bridge, picker, grants, reload hook and key store. The device rows must show these. They are still owed.

## Findings

### E1 EDITORIAL, fix-in-this-PR: the PR text is incomplete in three places
Source: `pr.md`. plan-level: no. A person never meets it; it misinforms a later reader.
1. "It keeps a `sync` row that it finds, with its permission" is not always true for 0.1.6. Its "forget all" over an unreadable store replaces the file and releases every grant (tag v0.1.6, `authority.rs`, `forget_all`). The plan names this as a known limitation; the PR text leaves it out.
2. The plan says that each known limitation gets one line in the PR body. These are missing:
   - An unreadable grant store at the sync pick says "Couldn't save the folder choice. Try again.", and trying again does not help.
   - An attachment near 1 GiB may be too much for a phone.
   - A phone clock that is far wrong can switch off the 2-minute wait.
   - A Sync in the background for more than about 2 hours may be stopped.
   - A Sync while the sync app is still writing is untested until #3097.
3. "Still open in this draft: Android build" is out of date. Build D of this commit passed.

### E2 EDITORIAL, fix-in-this-PR: the module comment names only the PC's place of the record
`src-tauri/src/sync_folder/mod.rs`, module doc, line "`record`: `<app_local_data>/.sync-folder.json`". On Android the record is in the no-backup folder, as `record.rs` says correctly. The rule matters: whoever places the record from this line would let the device tag travel. plan-level: no.

## The changed contracts
| # | Contract | Result |
|---|---|---|
| 1 | Save format, migration | Holds. The `saf` record bytes are pinned by a test. A bad `canon` or a fifth member is unparsable. The PC record is rewritten byte for byte. The store format is unchanged. In 0.1.6 the row passes the decoder, is never honoured as a workspace, survives sweep, forget and keep-list, and refuses an overlapping pick. 0.1.6 calls a `saf` record "unknown kind" and leaves it. |
| 2 | Order of writes | Holds. I followed take, row, record, removal and release, with each failure and each stop. A record or store write that reports an error has not replaced the file (`write_durable`: a failed folder flush after the rename is success), so the roll-back never releases the grant of a record that did land. |
| 3 | Persisted read, write, clean-up | Holds. Base files come from `local_dir` (R13 proves the test). Pieces: an answer to open or write ends the object in Rust and on the page. A handed-back pack wins over an earlier "stored" in `settle`. The password rules match MC-17362. |
| 4 | Outsiders | Holds. Both picks refuse an overlap in both directions. `replacing` leaves out only a `folder` row, so a stale chat folder with the same key cannot open a way in (R12). `check`, `forget` and the keep-list accept only `folder` rows. The page's Android file scope does not cover the no-backup folder. The three closed commands and the self-test keep their gates. New codes are fixed words; no reply, error or log carries a tree or path. |
| 5 | Android threads | Holds by reading. Every plugin call of the new code runs on a blocking thread. Lock order: authority, then record. No caller holds the record lock while it waits for the authority or the plugin. The reload hook runs on the main thread and takes only the session slot and the record lock, never a plugin call. At worst it waits for one small record write. |
| 6 | PCs | Holds. Raw bodies, headers and one `put_objects` call as before. `keepsOldSlots` is absent from a PC reply. Opener errors of the slot commands were all `io` before and still are. Texts are the same apart from `folderRefusedSyncFolder`. |

Library source opened for this (tauri 2.13.1, tauri-runtime-wry 2.14.0, wry 0.58.2): Android sends every call as JSON text, string headers arrive, and `onPageStarted` reaches the `Started` event of the hook.

## Other checks
- **Checklist items 1 to 10:** 2 to 5 and 7 to 10 are met in the diff. 6 (#3097 looks at the formats again) and 1 (loading backups in build M) are not part of the code. The PR carries item 8's limitation.
- **Gate table:** 50 open, 3 PC only, 1 Android measurement only. It matches the source and T15.
- **Row condition:** a normal build shows the same disabled row and reads nothing. "Clean up" and "Save the list of deletes" depend on a PC.
- **Edits to existing tests:** as the PR says. The gate scan is stricter. No expectation was weakened.
- **Commit messages:** the claims match the diff.
- **Translations:** all 35 read. No consequence is lost or added. The quoted "Forget this folder" equals the button in every language.
- **Accepted limitations checked:** MC-17360 (overlap refused, #3110), the spare row, both files unreadable, keys as text once per Sync. Their conditions still hold.

## Reproducers
| Test | Without the fix | With it |
|---|---|---|
| T7 | "the sync grant stays", left `[]` | passes |
| T27 | the log holds `prune:5opu...`, expected `[]` | passes |
| T28 | the opening at 0 s prunes | passes |
| T40 | `invoke` gets a `Uint8Array` | passes |
| T44 | 20971597 is not at most 8388608 | passes |

T27, T28, T40 and T44 ran against the base versions of `syncKeys.ts` and `syncNative.ts`. T7 ran with "forget all" calling the old function, not against the whole old tree.

## My mutants
| Mutant | Result |
|---|---|
| T7 "forget all" without the key | killed, 2 tests |
| R2 the row is ignored in the tree lookup | killed |
| R3 release before the old row is removed | killed, 3 |
| R4 the old row is never removed | killed, 2 |
| R5 forget leaves row and grant | killed, 2 |
| R5b forget drops the row before the record | killed, 2 |
| R6 every opener error is `access-lost` | killed |
| R7 unreadable grants answer `access-lost`, not `io` | **survived**: another text for a passing error |
| R8 "forget all" drops the sync row | killed, 2 |
| R9 the last step releases the chosen tree | killed, 2 |
| R10 the old row cannot be removed, its grant is released | **survived**: only the folder no longer in use loses its grant |
| R11 the sync pick ignores rows of an unknown use | **survived**: no build writes such rows |
| R12 `replacing` also skips a sync row | killed |
| R13 base files beside the record | killed |
| R14 `app-data` shown as `unusable` | killed |
| R15 no running check at the record write | killed, 6 |
| base `syncKeys.ts` | killed, 5 |
| base `syncNative.ts` | killed, 41 |
| byte count not reset after a call | **survived**: more small calls, the limit still holds |
| limit compared with `>=` | **survived**: at most one more call |
| wrong length at `obj_open` | killed, 6 |
| split only above four times the limit | killed, 11 |
| one direct call sends raw bytes | killed |
| 2 minutes with `<=` | killed, 2 |
| a future time counts as young | killed |
| 90 s in place of 2 minutes | killed |
| `access-lost` unknown to the upload | killed |
| `access-lost` unknown to the pull | **survived**: the upload's table is asked first |
| `pick-place` shows the overlap text | killed |
| `phone` test removed from `sweepLine` | **survived**: `phone` is in no table, so nothing changes |

Count: 30 rows, 23 killed, 7 survived. The last survivor changes no behaviour at all. T7 and the two base rows are the reproducers above.

## What I ran
- **TypeScript**, copy of the commit outside the repository, through the shared queue: 34 files, 1025 passed (transport, keys, `syncNative`, `syncNativePull`, `src/ts/syncFolder/tests`, the row, `src/lang`). Then the mutants.
- **Rust, coder's last test program:** `saf_tree::` and `sync_folder::`, 939 passed, 0 failed, 4 ignored.
- **Rust, own build of this commit with the mutants behind a switch:** switch off, 286 passed (`saf_tree`, `tests_folder_sink`, `tests_record`, `tests_session`, `tests_pick`); then one run per mutant.
- The first build attempt waited 60 minutes for memory and did not run. The second one ran.
- **CI of the PR** at this commit: all jobs green, one skipped (write guard).
- **Android debug build D** of this commit: passed (read in `result.json`, not rebuilt).

## Not checked
- Anything on a device or emulator, and the measurement build M.
- The Rust code of `target_os = "android"` beyond reading it and build D.
- Whether Android keeps a grant while a memory card is out.
- `pnpm check` and the full suites by hand; CI ran them.

## Device rows
N1 to N11, P1 and E1 are enough for what a PC cannot show. N1 proves the text form and the threads, N4 the reload hook, N6 lost access, N7 the refusal and "forget all", N9 the key files, N11 the pieces, E1 Android 11. N1 to N7, N9 to N11 and P1 have to pass before the PR is ready, and N8 has to have run, as planned.

## Non-blocking improvements
- N7 could also choose the sync folder over an existing workspace folder. That shows the new overlap text once on a phone. Cost: one more press.
- A test for R10 would hold the comment "a row that cannot be removed now stays named, so its grant stays with it".

## Maintainer questions
None.

## Simpler path
None found. One shared find-or-update step, one opener and the existing piece commands are already the small form. A fence in place of the refusal is #3110.

## Artifacts
In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf3/scratch/`: `g2/` (copy with switched mutants; its `node_modules` link is removed), `g2-base/`, `g2-mut.py`, `g2-rs.py`, `g2-ts.py`, `g2-mut.exe`, `g2-build.log`, `g2-rs.log`, `g2-prebuilt.log`, `g2-ts-*.log`.
**Note for the next Rust run:** the test program in `target/debug/deps` is now my mutant build. With `G2MUT` unset it behaves like the commit, but rebuild from the worktree before using it as evidence.
