# Device batch 3, B1: .rtb restore/export rows at scale and owed merged-code rows (#1831)

Date: 2026-12-11 to 2026-12-12. Session: #1831 ticket session. Nothing here is a product decision; verdicts are observations judged against the briefs. Perf figures are soft targets (MC-10715).

## Build and device

- Source: origin/main `d1daf57d2` (contains #1822, #1820, #1821, #1634 S-C and S-E, #1796). One MEASURE release build, signed with the persistent test key (cert 69c387cd...a29aaf). Signed MEASURE sha256 `3C0960B3...3BC1A9`.
- A DEBUG build (sha256 `114F9EED...82830E`) was installed for the rows that need `run-as` (DV11 asset listing) and `FORCE_LEGACY_BRIDGES` (#1762 D4). Its signature differs, so the swap needed the MC-3874 uninstall (evidence in the scratch folder, `mc3874-evidence.txt`). **The debug APK is still installed on phone 2.**
- Phone: phone 2, SM-N960N, serial 2ac80128013f7ece, lease `devbatch3-n9`. Never the Fold 7. Wi-Fi off, no reverses left. Synthetic data only. One device-tester subagent per run; I judged the results.
- Raw evidence: `%TEMP%\risu-devbatch3\p\` (result-r1a..r4c.md, ring, long-task, cpuprofile, poll logs, screenshots). It is outside the repo and not committed.
- Deviations: the F2 library holds 500 characters, not 485. F2.rtb is the old-build fixture (250907524 B, saved 11/21/2026), so the "older backup" confirm appears on every F2 restore.

## Verdicts

| Row | Verdict | Evidence |
|---|---|---|
| T27 DV11: kill during "Copy files", asset state | PASS (observation), partial-copy state not reached | r1b, r4b, r4c |
| T33 DV-S8-2 step 2: delete the export file in the assets phase | PASS (final run r3f); five earlier attempts (r3a-r3e) INCONCLUSIVE/NOT RUN | r3a..r3f |
| #1634 S-C restore rows | PASS | r1c |
| #1634 S-E sealed restore (small golden) | PASS | r3h |
| #1634 S-E sealed export at real size | NOT RUN | r3g |
| Plain-HTTP Chrome row (#1798/MC-10406) | NOT RUN (infeasible) | see below |
| #1740 D1 cold start | RAN; no pre-change baseline captured (soft bar) | r2a |
| #1740 D2 (a) portrait relaunch, (d) Hybrid remembered | PASS | r2b |
| #1740 D2 (b) rail, (c) remembered rail scroll | NOT RUN (landscape not obtainable) | r2b |
| #1793 DV-back1 B1-B4 | PASS | r2c |
| #1762 D4 bridge marks | PASS (bm=L plain, bm=G forced legacy); crash-record view NOT RUN | r4a |
| #1718 D-2 retest | NOT RUN | not scheduled in any run |

## T27 DV11

F2 restore (500 characters, 250907524 B) force-stopped during "Copy files".

- Release build (r1b): force-stop at T0+12.04 s. After relaunch Home showed "Characters (19)" (the F1s profile), no recovery screen, no dialog, no notice. `run-as` is refused on release builds, so the asset directory was not listed there.
- Debug build, two attempts (r4b: force-stop at T0+12.10 s; r4c: T0+4.06 s with 27.7 of 214.2 MiB shown). Asset directory is `assets`, not `files/assets`. After F1s: 53 entries. Immediately after the kill: 567 final-named entries, 0 `risu-write-*.tmp`, 0 directories, 8069693 bytes. 514 of the 567 are new (mtime split); the same count after relaunch and after the completed second restore. Characters stayed at 19 after the kill.
- Reading: the debug build's copy had already put all 514 assets in place when the stop landed (the progress text lags the copy), so the "partially copied" state was never observed. What is shown: a kill in "Copy files" leaves no temp files and no half-written names, and the old profile intact. The post-restore notice `rtbRestoreCopiedKept` was never seen on completed restores either; it is only appended to error and declined texts, so that is expected.
- Baseline (Dec-7 R4): Copy files 25.2 s, total about 162.7 s, kill at 8.0 s with no listing. Current Copy files phase: 11.7-11.9 s (r1c, three arms, release build). Different data generations, so only the order of magnitude compares.

## T33 DV-S8-2 step 2

Make a backup (.rtb, no password), delete the saved file by exact name while the assets phase runs. Attempts r3a..r3e failed for setup reasons (the save dialog opened before my screenshots so the name was unread; a wrong guessed name; the date rolled to 20261212 after midnight; the maintainer was not at the phone for two dialogs). I disclose all of them. Final run r3f:

- Save dialog default name `local-20261212.rtb`; the maintainer tapped Save.
- `rm -f '/sdcard/Download/local-20261212.rtb'` spawned the instant the poll saw "Add assets, Write file Assets 332 / 514"; exit 0.
- About 440 ms later the export ended with the notice "Couldn't save the backup. Your data wasn't changed. The backup failed. The backup file is incomplete and could not be deleted by the app. Do not use it: delete it yourself, then run the backup again."
- Ring: `export reopen size check: written=250907620 reopened=2559119`. A 2559119-byte file existed at the exact name afterwards; I removed it by exact name. App usable, Home "Characters (500)".
- Verdict PASS: a file deleted underneath the export is detected by the reopen size check, the user gets the explicit failure text, and the app stays healthy. Earlier (Dec-7) the file was deleted at "Add other app data". Note the failure text says the file "could not be deleted by the app" and a partial file really was left, so the text is accurate.
- Disclosure: the picker listed names `local-20261211.rtb (1)`, `(2)`, `(3)` and a greyed `local-20261212.rtb` that exact-name `ls` reported absent; the picker list and the filesystem view differ. Earlier-batch files `local-20261211.rtb` (47641484 B) and `... (1)` (47641483 B) are untouched on the phone.

## #1634 S-C restore (F2, 500 characters)

Arms: W = worker default; M = knob `risu-measure-rtb-block=main` (forced main thread, a pre-S-C-like baseline); W2 = knob removed. Release MEASURE build, same phone, F2.rtb.

| Arm | Block ring note | Copy files | Load the backup | memory-YES to Home | PSS min / max |
|---|---|---|---|---|---|
| W | `worker=38 main=13` | 11.7 s | 12.9 s | 27.2 s | 190.8 / 250.0 MB |
| M | `worker=0 main=35 reason=disabled` | 11.9 s | 16.2 s | 30.6 s | 201.4 / 299.1 MB |
| W2 | `worker=38 main=13` | 11.7 s | 18.3 s | 32.5 s | 200.1 / 269.2 MB |

- Worker routing is observable: 38 blocks inflate in the worker, 13 stay on the main thread; the knob forces all 35 to main.
- PSS minima include the idle wait before the YES (arm W especially). Peak memory is lower with workers (250 / 269 MB vs 299 MB). Wall time is mixed: W beat M, W2 did not (thermal state differed, TYPE_CPU 32 vs 38 before W2). One sample per arm; no conclusion on time.
- Longest main-thread long tasks in the restore window: W five entries 51-173 ms; M 150-197 ms; W2 99-167 ms. Commit note in M/W2: 4742 units in 103 calls, invoke 14.1 s / 16.3 s.
- The ring and long-task tail of arm W was lost to the page reload (poller without history); the arm W block note was read before the YES.
- Compared with Dec-7 R4 total about 162.7 s (a different, earlier build and larger kill-prone path), the current whole restore is about 27-33 s from the memory confirm to Home.

## #1634 S-E

- Sealed golden `v1-sealed-small.rtb` (96661 B): wrong password gives the prompt back in 229 ms with "That password does not open this backup. Check it and try again. If you are sure it is right, the file may be damaged." Correct password restores in about 2.0 s from OK to "The backup was imported" (ring `restore rtb blocks worker=0 main=19`); Home "Characters (2)". Plain twin (96109 B) restores the same. PASS.
- Observation: "Checking the password..." was never caught by the 80 ms poll. After each small restore the Settings page showed the older layout buttons ("Save Backup Locally", "Load Backup Locally"), not the "Make a backup" layout seen before; the fixture's imported settings can bring that. Not investigated.
- Sealed export at real size: NOT RUN. The dialog opened at 07:30:45 and sat 10 minutes with nobody tapping Save; Back was sent once and no file was written. Note that nothing was lost: the export just never wrote.

## Plain-HTTP Chrome row (#1798/MC-10406)

NOT RUN. The row needs Note 9 Chrome reaching the app over plain HTTP at a non-secure origin. With Wi-Fi off and the guard (no Chrome CDP forward form), the only reachable origin is 127.0.0.1 through a reverse, and 127.0.0.1 is a secure context, so the insecure-context behaviour cannot be exercised. It needs a LAN origin or a guard form for it.

## #1740 D1 cold start (500 characters, MEASURE)

Long task starting at `loadedStore-set` (page ms), six cold starts:

| run | loadedStore-set long task (ms) | home-first-frame minus loadedStore-set |
|---|---|---|
| profiled 1/2/3 | 532 / 509 / 512 | 551 / 537 / 532 |
| unprofiled 1/2/3 | 443 / 453 / 450 | 463 / 470 / 467 |

- Profiled top self-time functions in that window: `n@settingsOrigin` about 60 ms, then `yt@shared`, `Zr@shared`, `ve@index`, GC. The lattice draw and rail viewport read names from the brief (`Oe`, `se`, `cV`) are absent from the minified profile; they were not mapped to other identifiers.
- No pre-change baseline was captured in this batch, so no improvement or regression is claimed: the long task is about 0.45-0.53 s on this phone. Soft bar only.

## #1740 D2

(a) Portrait cold relaunch: Home complete by 3.5 s; frames between 1 and 3 s were not captured, so an empty flash in that window is neither seen nor ruled out. (d) Hybrid mode persisted over a cold relaunch (Hybrid Home shown at 3 s; Roleplay never appeared in captured frames). Mode restored to Roleplay afterwards. (b)/(c): `user_rotation=1` read back as 0 after each app launch and the app stayed at innerWidth 411 portrait, so the rail was never shown. Rotation settings were restored.

## #1793 DV-back1

B1 Utility then Back leaves to Home. B2: preset editor Back closes the editor then Back leaves Utility; workspace manager and history Back close the panel, final Back goes Home. B3 chat Back goes Home. B4 Back on Home shows the toast "Press Back again to quit" and the app stays alive 5 s. All as intended. PASS.

## #1762 D4

Script tool driven end to end (mock server on a reverse, tool call `rtn`). Marks in `no_backup/exit-record/marks.cur`: p=1 (plain relaunch) and p=2 (plain `am start -S`): `bm=L`; p=3 started with `--ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true`: `bm=G`. Tool runs returned "Tool steps of this run rtn ran {}" in all three. PASS. Crash-record view of `bridge=legacy`/`bridge=listener`: NOT RUN (not located).

Observation to hand to the owner: on the legacy-flag start Home showed "This device cannot read the saved key of: 127.0.0.1:6250, mockd4. Enter the key again for each of them. The old saved key is left untouched until you do." It was not seen after the plain start (that start was not screenshot-checked on Home). The debug build had just replaced the test-key install via the MC-3874 uninstall, so the Keystore key from the earlier install is gone; that is the most likely cause but I did not investigate. I tapped OK and did not re-enter keys.

## #1718 D-2 retest

NOT RUN. It was not part of any dispatched run in this batch.

## Rows to rerun after #1634 S-A/S-D and #1709 S4 land

- Sealed export and sealed restore at real size (S-E), with the maintainer at the phone, a poller running before Start, and the date-based default name read from the dialog.
- Restore at real size again for the worker routing and memory figures, with W/M/W2 on a cooled phone and the ring history poller from the start.
- DV11 partial-copy state: needs a kill before the asset copy completes (an earlier kill point than 4 s on the debug build, or a release build with a listing route).
- D2 rail rows and the empty-flash window, with a real landscape device or an emulated width.
- Plain-HTTP Chrome row, #1718 D-2 and the D4 crash-record view.

## Disclosures

- The debug APK remains on phone 2 (its profile holds the F2 restore, connection `mockd4`, preset `d4`, workspace "Workspace" with script `rtn`).
- One runner ran `forward --list` (a form outside the allowed list; the guard passed it). It printed a foreign forward for serial 29f3cde9193f7ece, untouched.
- The native file picker opened once (R1a ordering error); one Back, no input to it. Fixed by running `pick.mjs --click-text YES`.
- The reset helper `end` ran: released, `needsReset: false`, baseline equal. The build lease and phone lease are released; scratch worktree removed (jniLibs link deleted first).
- Raw evidence is in `%TEMP%` only and will not survive a temp cleanup.
- Also undisclosed above: `pm clear` ran twice (r1a, r4c, to a first-run state before F1s), the first-run wizard "Skip setup" was tapped after the sealed restores (r3h), and a runner `logcat -d` call hung as a leftover background task.
