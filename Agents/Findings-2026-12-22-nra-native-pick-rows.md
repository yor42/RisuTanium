# Findings: native-pick device rows owed by the nra and nrb batches (DV1-DV4 of #2595/#2545/#2597, DN1-DN4 of #2690)

Date 2026-12-22. Refs #2595, refs #2545, refs #2597, refs #2690. Observations only; no application code changed, nothing closed. Judgements are the orchestrator's; the runners (`device-tester`, one dispatch per run) recorded observations. Raw files stay in `%TEMP%\risu-b715\nrapick\` (not committed): `runA`, `runA2` (stopped at install and at the picker folder), `runB` (Step 2, `.rtb` export, DV1), `runC` (DV2), `runD`, `runD2` (DN3/DN4 first attempt), `runE` (DV3, DN1, DN2), `runF` (DN3/DN4 rerun), each with `result.md`, `adb-commands.log`, `shots\`, poll logs; `endA`, `endD`, `endD2`, `endF` (end census and helper evidence); briefs `brief-run*.md`.

## Build identity

The work needed two builds, because lane A asked for the #2721 rows (DN1-DN4) in the same run after #2721 merged. DN1 replaces DV4 and changes the boot-screen behaviour, so DV3/DV4/DN1-DN4 ran on the newer build.

| Item | Build 1 (DV1, DV2) | Build 2 (DV3, DN1-DN4) |
|---|---|---|
| Source | `origin/main` `cb6c6f2e4237340c86362f504d4d98a177f3d615` (merge of #2720, the guard fix) | `origin/main` `498b3ed5896a646c6991e92047617d2cf75ca983` (contains #2721, merge `07c2ba6c5`) |
| Build | `build-apk.ps1 -Kind debug`, verdict pass, slot B and the `android-build` lease held and released | same |
| Worktree state after build | `git status --short`: `AndroidManifest.xml` and `gradlew` (line endings only); `git diff --ignore-cr-at-eol --stat` empty | same (`post-build-diff3.txt` empty) |
| APK sha256 | `c49e0e7e38021f66e0adf09fd7f9b8626aedb55a8b4f93f772fd08ffe8c2166f` (741,315,505 bytes) | `f20e75980e207a304772b08b4568dd7c1f759f973a6bccf47bbfde6f5affc3f5` |
| Install | helper `start` ran `install -r` and `apk-readback` (exit 0) after the signer-mismatch uninstall below | same, on phone 2 (first call ok) |
| Phone | Note 9 phone 2, `SM-N960N`, serial `2ac80128013f7ece`, ports 6310-6311, lease `nrapick-phone` | phone 2, lease `nrapick-phone4`; phone 1 (`29f3cde9193f7ece`, lease `nrapick-phone2`) only for a stopped first attempt of DN3/DN4 |
| Fixture | synthetic `nradv-160m.bin` (228,498,102 bytes, 50 characters, seed 2595); the `.rtb` (`local-20261222.rtb`, 228,493,494 bytes) was exported by the app from it | same files |
| Network | `net-status` `wifi_enabled=off associated=no validated=no` at start and end of every run; `reverse --list` empty; no Wi-Fi window |  same |

Signer mismatch (MC-3874): both phones held an installed `io.github.yor42.risutanium` signed with another key (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`, no signer detail printed). The orchestrator authorised one `uninstall` per phone on the maintainer's 2026-12-22 ruling (empty synthetic playground); phone 2 once, phone 1 once. The phones keep the debug build under test, not the stock APK; no stock reinstall was requested.

## Route and what changed since the first attempt

- The #2718 exit-4 shape did not recur: `pick --name` parsed the dump on every use in this batch (about 20 picks across the runs).
- First pick attempt on phone 2 failed with exit 3 PICK-LOCK `no-match`, not exit 4: the native picker opens at the last used folder (`RisuSafSelftest` left by the SAF session), not Downloads, so the pushed file was not on screen. STOP rule followed (Back, sweep, stop). The picker reopened in Downloads once a save sheet had used it, and stayed there. On phone 1 the picker opened on "Recent", where an adb-pushed file does not appear, so the DN3/DN4 first attempt there stopped by the STOP rule and the rows moved to phone 2. Observation for the live-checks page: before a native `pick --name` row, read the picker's folder title and check the exact file name is on screen; `Recent` does not list adb-pushed files.
- All native presses were `offset`, `locate-css` on the app's own YES button and `tap`, then `pick --name` and `tap`. No coordinate input on picker controls. Front-picker sweeps at start and end: DocumentsUI adj 900 (not in front) every time; Backs sent only where noted (2 Backs after the PICK-LOCK stop).

## Rows

| Row | Arm | Build | Result |
|---|---|---|---|
| DV1 `.rtb` interrupted: notice once | native (picker link) | 1 | PASS (runB, try 1) |
| DV1 relaunch again: none | native | 1 | PASS |
| DV1 completed native `.rtb` restore: none | native | 1 | PASS |
| DV2-1 `.bin` force-stop mid-copy: notice once, then none | native | 1 | PASS (runC) |
| DV2-2 `.bin` reload mid-copy | native | 1 | OBSERVED: interrupted text from +3 s, no reattach card sampled (this build predates #2721; the successor row is DN4) |
| DV2-3 completed `.bin`: none | native | 1 | PASS (relaunch count by screenshot only; CDP fetch failed) |
| DV3 `pm clear`, boot screen, pick `.rtb`: native copy and commit | native | 2 | PASS for copy card with bytes and commit to home; native service check OWED |
| DV4 (replaced by DN1) | native | 2 | see DN1 |
| DN1 reload mid native copy on the boot screen | native | 2 | PASS for card over the boot screen, end text once, same-file re-pick lands, relaunch none; "press Restore while copying" sub-item BLOCKED by timing |
| DN2 different `.bin` after the end text | native | 2 | PASS |
| DN3 live profile, `.rtb`, reload mid-copy | native | 2 | OBSERVED, differs from the handoff (no card in 3 of 3): issue #2734 |
| DN4 live profile, `.bin`, reload mid-copy | native | 2 | PASS with caveat (card seen in one sample; one start) |

### DV1 (`.rtb`, native link), PASS

Phone 2, build 1, 50-character library from a native `.bin` pick, `.rtb` exported through the save sheet (`pick --id android:id/button1` then `tap`, `Download/local-20261222.rtb`).
- Force-stop right after the first copy-phase reading (bar 40, "Copy files"; pick-to-stop about 13-14 s, an estimate). Relaunch: "The backup restore was interrupted. Restore the same backup file again to finish." exactly once (`runB\shots\b13-relaunch-after-int.png`), dismissed. Force-stop and relaunch again: none (`b14-relaunch2.png`). A completed native `.rtb` restore (to home, 50 characters), force-stop 3 s later, relaunch: none (`b16-rtb-done.png`, `b17-relaunch4.png`).
- `run-as ... ls assets` after each stop: `risu-write-*` 0, `*.tmp` 0 (319 files).
- The native task card showed step list, bar and "This step can't be stopped"; no byte line was captured for the `.rtb`.

### DV2 (`.bin`, native link)

- DV2-1: force-stop 7,069 ms after the pick started, at "Finish copying files 167.1 MiB" (bar 63). Relaunch: text once (`runC\shots\c4-relaunch1.png`); again: none (`c5-relaunch2.png`). PASS.
- DV2-2 (build 1, before #2721): `location.reload()` at the first "Finish copying files" reading (bar 50, no MiB). After the reload: "Loading" at +0.3 s, home with the interrupted text from +3 s, no restore card at +0.3, +3, +15 or +60 s, text stayed to +60 s. The four reload screenshots failed (runner variable clash); one frame at about +75 s shows the text dialog (`j-after-60s.png`). Relaunch notice counts by screenshot only (CDP fetch failed): none visible. Not judged as a defect: build 1 does not contain the early reattach.
- DV2-3: a completed native `.bin` restore (home at about 18 s), force-stop about 4.6 s later, relaunch: no dialog (`m2-relaunch.png`, `m3-relaunch-b.png`; screenshot only).
- One start (attempt 3) produced no card for 60 s after a matched pick and tap; no cause established (counted outside the four starts, which were the cap).

### DV3 (#2545, boot screen, native copy), PASS with one item owed

`pm clear`, first-run Welcome, "Restore a backup", two confirms, native pick of `local-20261222.rtb`. A "Restoring a backup" card appeared over the dimmed Welcome page with steps (Check contents done, Copy files active), "185.7 MiB / 214.9 MiB" and "This step can't be stopped midway" (`runE\shots\dv3-s5.png`); the bytes rose 51.1, 94.8, 138.7, 214.9 MiB (poll log `dv3-poll.log`), then "Load the backup", "Restore other settings", reload to home with 50 characters about 36 s after the pick (`dv3-s9.png`). Force-stop and relaunch: no interrupted text. This settles that the copy runs natively from the boot screen with a captured link and a visible byte card. Owed: the `dumpsys activity services` check for the KeepAliveService restore line (the single call did not fire; not retried).

### DN1 (replaces DV4: reload mid native copy on the boot screen)

Three `pm clear` starts, reload through `location.reload()` at bar 40:
- Card: about 0.1 s "Loading", then the boot card "Opening storage 1/7" and, together, a card headed "Finishing an interrupted restore" with "Copy files 204.0/214.9 MiB" (and 187.1/214.9, 203.6/214.9 in the other tries), English (boot/system language, fresh profile), until "Applying settings 7/7", then the Welcome screen with "The backup restore was interrupted. Restore the same backup file again to finish." once (poll `dn1-poll.log`; frame `runE\shots\dn1-post300.png`, read by the orchestrator: card over the dimmed Welcome page).
- Re-pick of the same file after the end text: it landed (a new native copy card over the Welcome page, bar 0 to 80, reload, home with 50 characters, no interrupted text after). A second native copy therefore ran for the re-pick; the older DV4 wording "no new native open" does not describe this design and is not what was observed.
- Relaunch after that: none.
- BLOCKED: pressing "Restore a backup" while the copy is still running (expected: busy error and no picker). In 3 tries the Welcome page text appeared only after the copy ended; the one press landed after the end text and opened the first confirm. The 3-try cap was used (one try lost to a runner script error). Owed for a person or a tighter script; MC-15041's refusal is therefore not observed on a device.

### DN2, PASS

Same route to the end text (reload at bar 40; card "Copy files 187.1/214.9 MiB" visible together with the Welcome text in one sample), then a different file, `nrapick-160m.bin`: it landed (bar 17 to 83, reload, home, 50 characters), the memory notice showed, no interrupted text followed, none at relaunch.

### DN3 and DN4 (live profile, app language set to Korean, system `en-US`)

The first attempt (`runD2`, build 2) reloaded in "Check contents" and "Read the backup", before the native job existed, so it proved nothing; the rerun (`runF`) reloaded at the copy step (bar 40 for the `.rtb`, bar 50 for the `.bin`; an in-page 20 ms watcher called `location.reload()` for three of the starts).
- DN3 (`.rtb`), 3 of 3 reloads: no restore card appeared over the boot screen in any sample (0.2-0.3 s spacing); the boot card was the only progress element; Home came at about +1.9 s and the Korean end text showed on Home once, none at relaunch. This differs from the handoff ("card before Home"). Not established whether the card is too short-lived to sample or is not adopted on a live profile: **issue #2734**.
- DN4 (`.bin`), 1 reload at bar 50: one sample at +1,002 ms had the dialog "Finishing an interrupted restore" (English) with "Copy files" beside the boot card; from +1,144 ms the English end text "The backup restore was interrupted. ..." sat over the boot screen until Home (`runF\shots\dn4b-post1500.png`). On Home the UI was Korean while the text stayed English until dismissed. Relaunch twice: none. Caveat: one start, one sample with the card.
- Language: card and end text over the boot screen are English (system `en-US`, boot language) while the saved app language is Korean (KL1/MC-15221 expectation: boot language until install). DN3's text on Home was Korean (saved language).

## Observations outside the rows

- A `.bin` restore resets the saved app UI language to English; the runner re-set it to Korean before each DN row. Not part of this batch.
- A "your data is newer than this backup" third confirm appears in the `.rtb` flow when data was saved after the backup was made.
- After a completed `.bin` restore a memory-notice sheet covers the page (as the previous run saw); the earlier note that a restore started under it shows no card was not re-checked.
- Runner slips, recorded: one case-insensitive PowerShell variable clash (lost four screenshots), one alias clash (`Gp`), one off-list `shell dumpsys activity activities` call (not refused, not retried), a 5th pick+tap counted outside the cap of 4. No input landed outside the app or the picker routes; no exit 89, no PICK-LOCK except the one described, no lease lapse. The leader's Git Bash `rm` for a phone-1 file first ran with a mangled host path and did nothing; it was repeated with path conversion off.

## Maintainer-only rows

None that need a real finger. DN1's "press Restore a backup while copying" and DV3's native-service check can be tried again by the same script with a tighter trigger.

## Issues filed

- #2734: DN3, live-profile `.rtb` reload mid-copy shows no reattach card in 3 of 3 tries (needs a look before any change).

## Cleanup

`nrapick-160m.bin` and `local-20261222.rtb` removed from `/sdcard/Download` on phone 2 by exact name (guard `rm`, then `ls` no such file); the `RisuSafSelftest` copy was already gone. `nrapick-160m.bin` removed from phone 1's Download the same way. Other files in those folders were not created by this run and were not touched. Both phones were ended by the reset helper (`pm clear`, census clean, `needsReset` false) and released; both keep the debug build under test.
