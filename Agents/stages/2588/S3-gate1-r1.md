[REJECT]

# Gate 1, round 1: plan-r2.md for #3107 (sha256 b88ab26f, checked), base 4588b40e3

## Summary
- **The mechanism holds.** Record in the no-backup directory, a `use:"sync"` row, refusal at both picks, password timing, gates and reload hook were read against the source. I found no path that loses saved data, leaks a key or lets an assistant tool reach a sync file.
- **Four things block.** One is a hole in the pick steps on the path that MC-17361 tells people to take. Two are required device rows that cannot give their evidence. One is a text that fails an existing test.
- All four close with a few lines in the plan. No redesign, no new stage.
- One maintainer question: the refusal of a whole card or drive against MC-13050.
- I ran two existing test files and one regular expression. Everything else is source reading, and is marked so.

## Findings

### F1. SUBSTANTIVE, defect, blocks-merge: picking the same folder again can make the grant store unreadable
- **Contract:** the store codec. A second row with the same `(use, key)` makes the whole file `Unparsable` (`saf_tree/store.rs` `decode`; pinned by "duplicate use and key" in `saf_tree/tests.rs`). Also the plan's own invariant 1.
- **State:** access to the sync folder is lost. The `sync` row is still in the store. The person chooses the same folder again, as the new text tells them.
- **Expected:** one `sync` row for that key, naming the new spelling, and a readable store.
- **Predicted from the steps as written:**
  - Step 3 takes the grant, because it is not held. Step 4 says "Write the store with the new row beside the old one" and makes no exception for an equal key. That writes two rows with the same `(use, key)`.
  - The write succeeds, and the next load is `Unparsable`. Every workspace folder then answers `not-saved`, and every later pick of either kind is refused until "Forget all folders".
  - The table line "Same key: the grant is taken for the new spelling, an old one is released" shows the right intent, but not how the row is written.
  - The rollback has the same gap. "A row that this pick added is removed again" does not cover a row that was replaced in place. After a failed record write, the row must get its old `treeDocId` back.
- **No planned test would notice.** T10 checks the grant, the tag and `folders`. It does not check that the store still loads. The opener does not need the store (`tree_of_key`), so Sync keeps working and hides the damage.
- **How a user gets there:** lost access, then the same folder. This is the ruled way out, so occasional use. **Loss:** all workspace folder choices on that phone. No sync data.
- **Evidence:** source reading. The existing `Authority::pick` already does it right: it looks for the key and updates that row in place.
- **Closure:**
  - Step 4 says: replace the row with the same key, otherwise add one.
  - The rollback restores a replaced row.
  - T10 also asserts that the store loads with exactly one `sync` row and that a workspace row beside it still works. It has one case with the same spelling and one with another letter case. The second case includes a failed record write.

### F2. SUBSTANTIVE, verification-gap, blocks-merge: row N8 cannot measure a run with the screen off
- **Contract:** point 9 of the handoff (check the keep-alive on a phone). N8's result is also the only thing that reopens the scope cut "Keep-alive unchanged".
- **Input:** 4,000 made-up images of about 10 KB.
- **Expected:** a run that outlasts 12 minutes. The plan calculates 17 minutes "at the measured 0.26 s each".
- **Predicted:** the run ends far sooner.
  - The 0.26 s is per **published file**. It comes from 256 separate small publishes in stage 1's self-test (row G9 in the handoff of commit 0376c5d55).
  - A Sync does not publish one file per image. Images go into asset packs of 64 MiB (`policy.rs`, `PackClass::target`), and a pack closes only when the next object does not fit (`push.rs`, module comment). 4,000 x 10 KB is about 40 MB, so one pack.
  - The planned repeat with twice the images gives about 80 MB, so two packs. G9 measured a raw 32 MB pack at 0.5 s.
- **Effect:** the row counts as run and leads to no question, although nothing ran with the screen off.
- **Evidence:** source and the recorded G9 numbers. I did not measure a Sync.
- **Closure:**
  - Size the run by bytes, from the pace noted in the first 2 minutes, or use another way that keeps it running. Give the new data ceiling.
  - State that a run which ends before the screen was off for 10 minutes is "inconclusive" and does not count as "must have run".

### F3. SUBSTANTIVE, verification-gap, blocks-merge: the record's location on Android has no proof that can be carried out
- **Contract:** the device record and tag do not travel (issue #3107, handoff point 8). The plan calls the record "final from the next release on".
- **Required evidence in the plan:** T4 with mutant M16, and N1's "list the app's file names once". N1 also replaces the dropped backup row.
- **Why neither works:**
  - All rows use a measurement build with `risuMeasurePackage=1`. That is a release build (`build.gradle.kts`: the suffix exists only for `release`, and only `debug` sets `isDebuggable`). The device README says a measurement build is a release build and that a release install does not have `run-as`. The app's private files therefore cannot be listed. The guard would allow the call; Android refuses it.
  - T4 runs on the host over recording ops, so the test hands in the path itself. The choice of directory sits behind the Android target and is not compiled there. M16 survives T4.
- **N3 has the same problem.** It makes one key and one file unreadable but does not say how. That needs `run-as` or a call by hand, and the plan forbids calls by hand.
- **What could go wrong unseen:** the record lies in the backed-up part. Two phones then share one tag and can delete each other's temporary files. An upload fails; no saved data is lost.
- **Closure:**
  - Take the file list of N1, and N3, on a debug build with `VITE_RISU_MEASURE=1`. The device README describes such a build. Or name another way that works on the build used.
  - Make the location a pure function that a host test can call (reported no-backup directory in, record path out). Add a source scan that no Android path calls `record_file_path` with the app data directory. Point M16 at that test.

### F4. SUBSTANTIVE, defect, blocks-merge: the lost-access text fails an existing test and gives the wrong step after a Check or a password change
- **Contract:** the packet ("existing desktop tests pass unedited, except the one the handoff names"), and the plan's open item 2 ("No existing expectation changes").
- **State:** `access-lost` joins `PushStopCode`. The test "a clean-up, a Check or a password change never says that a Sync stopped or asks to sync again" (`texts.test.ts`) runs `retryStopText` over every stop code. Only three codes are excepted.
- **Expected:** green without an edit. **Predicted:** red. The draft says "connect it and sync again", and the test forbids "sync again".
- **Evidence:** I ran the test's regular expression over the draft text; it matches "sync again". The test file passes on the base (see Evidence).
- **For users:** someone who pressed "Check and repair" or "Change password" is told to sync. Normal use of a phone whose card is out. Nothing is lost.
- **Closure:** one wording that fits every press (for example "connect it and try again"), or a second text for those presses in `RETRY_GROUP_TEXTS`. The test stays unedited. MC-17361 fixes the content, not these words.

### F5. EDITORIAL, fix-in-this-PR: mutant M11 is not killed by T11
If `tree_of_key` accepts a read-only grant, `SafSink::open` still refuses. `AndroidTreeIo::root` asks for read and write and answers `Revoked`, which becomes `RootMissing`, so the page still gets `access-lost`. Add a direct check of `tree_of_key` with a read-only grant, for example in T6.

### F6. EDITORIAL, fix-in-this-PR: two inaccuracies in the file lists
- `syncRun.ts` is missing from stage 3. Its `PUSH_STOPS` and `PULL_STOPS` are complete `Record`s over the stop codes, so a new code does not compile without a line there.
- "Forget all takes an optional sync key" changes a method that existing tests in `tests_authority.rs` call without an argument. Keep `forget_all()` and add a second method, or name the edit.

### F7. EDITORIAL, fix-in-this-PR: N5 does not say how the flush time is read
Nothing in the page or in `pull.rs` reports it. Name the method, or time the whole Sync and say so.

## Maintainer questions
**Q1 (policy-conflict): may a phone refuse a whole memory card or USB drive as the sync folder?**
- MC-13050 says for the sync folder: "Drive roots and mount points are allowed." It names no platform. For MC-13055, which names none either, the plan follows the ruling on phones. Here it refuses with `pick-place` and lists a known limitation.
- The refusal has a technical reason. Below a root, the access layer builds names as `<tree id>/<name>`, which does not fit `XXXX-XXXX:` with an empty path (read in `plugin.rs` `row_of`; not run).
- Existing behavior: no phone can choose a sync folder today. PCs allow a drive root with a warning.
- Options: allow it with the warning PCs show (needs a change in the access layer); not in this PR, build later; never on phones.

No other product choice of the plan lacks a ruling. The 2-minute wait is recorded under MC-17362 as derived, not ruled.

## Non-blocking (advisory)
- An unreadable store at the sync pick answers `io`: "Couldn't save the folder choice. Try again." Trying again never helps; "Forget all folders" does. Rare (a damaged file). One line in the PR body.
- The plan does not say that the phone pick checks for a running Sync before the picker opens, as the PC pick does. Rollback covers it, so this only saves a wasted choice.

## Simpler path
None found for the mechanism. Reusing the grant store with a second `use` is already the small solution, and the refusal instead of a fence keeps the PR smaller. F1 becomes simpler if `pick_sync` shares the find-or-update step of the existing `Authority::pick`.

## Answers to the brief's points
| # | Result | Basis |
|---|---|---|
| 1 Record | Users of the path: `pick.rs`, `session.rs`, `slots.rs`, `folder_fs/commands.rs` (desktop only), and `removed.rs` through `record_path.parent()` (its command stays closed on phones). The plan covers them. Base files keep the app data directory through the separate argument. The path needs the plugin and is asked for on a blocking thread, at most 30 s. A failed registration answers `folder-unsupported` and the app starts. Proof of the location: F3 | Source |
| 2 Grant store | Crash points hold for different folders. Sweep, forget, keep-list and release compare rows of every use, so neither side releases the other's grant. Lock order is sound: nothing waits for the main thread under the record lock. Same key: F1 | Source |
| 3 0.1.6 | Confirmed. `authority.rs`, `refuse.rs`, `store.rs` and `key.rs` are identical at 85fd31b75. Session commands are gated there | git diff, source |
| 4 Refusal | Holds for letter case, volumes, rows that are not honoured and an unreadable store. A grant without a row is unusable for the tools, because `check` needs the row. `.ssh` folders: only the sync pick opens up | Source |
| 5 Password | The old file always goes at some later opening. Three files, a second change and PC openings behave as the table says. A `created` in the future switches the 2 minutes off; that still meets MC-17362. PC paths change only behind the flag | Source |
| 6 `access-lost` | Only from `RootMissing` on a `saf:` folder. A timeout or a failed query stays `io`. Pending work survives, because nothing is written before the opener and base files are keyed by folder id | Source |
| 7 Reload | `Builder::on_page_load` reaches wry's `onPageStarted`, which Android calls for the main frame. Fragment changes should not trigger it (general knowledge). The hook runs on the main thread and only takes short locks. N4 is the real test | tauri 2.13.1, tauri-runtime-wry 2.14.0, wry 0.58.2 sources |
| 8 Gates | 54 = 50 + 3 + 1, checked against `lib.rs`. No opened command needs a PC-only part once the pick has its phone branch. Normal builds show the same disabled row | Source |
| 9 Two phones, one base | Safe. Own temporary files are matched by tag, and the new phone has a new one. A pending push is judged against the folder, and a phone deletes no packs | Source |
| 10 Tests | T7, T27 and T28 can fail on the base for the reason they name. T7 only needs its call adapted. The extra row in `STOP_ROWS` is acceptable: that table must list every code. Problems: F1, F3, F4, F5 | Source, one run |
| 11 Device rows | N8: F2. N1 and N3: F3. N5: F7. The guard allows `mv`, `dumpsys battery` and pulling a folder on the Note 9 | Guard README |
| 12 Product choices | Q1 | Records |

## Evidence
- Snapshot: 4588b40e3, with only `Agents/mc/syncsaf3.md` untracked. The status was the same after my work.
- Run through the queue: `vitest run src/ts/syncFolder/tests/texts.test.ts src/ts/drive/sync/tests/syncKeys.test.ts --maxWorkers=2`. Result: 2 files, 116 tests, all passed. This shows that the base is green, nothing about the plan.
- Run with node: the forbidden-words expression of `texts.test.ts` over the plan's draft text. Result: match, "sync again".
- Not run: Rust tests, Android builds, any device. F1, F2 and F3 are read from source and records, not reproduced.
- Not checked: Kotlin beyond the no-backup call, the pick intent and the missing-document case; the translations; whether 60 s is the right limit in N5.

## Artifacts
- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf3/scratch/g1r1-retry.mjs` (the expression check)
- This report. No repository file was written.
