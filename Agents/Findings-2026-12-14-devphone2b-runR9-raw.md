R9 result: PARTIAL. Firefox booted the app on an insecure origin; .bin import and unsealed .rtb export/restore ran; NO sealed export and NO aead/sha256 ring lines were observed. Note 9 phone 2 (2ac80128013f7ece), 2026-12-14, 10:27-10:46.

Guard form: node adbg.mjs --serial 2ac80128013f7ece --log R9\adb-commands.log --own-ports 6318,6319 --own-package io.github.yor42.risutanium -- <args>. Full list in adb-commands.log. Screenshots s1..s36.png, strip1-4.png (stitched crops of the wrapper output line) in this folder. Taps by coordinates taken from my own screenshots; no system picker used; no CDP (Firefox has none); no forward on 6318.

## Setup
- net-status start: wifi_enabled=off associated=no validated=no. reverse --list at start: empty. `reverse tcp:6319 tcp:6319` exit 0 (prints 6319); list: "UsbFfs tcp:6319 tcp:6319" (mine only).
- `shell am start -a android.intent.action.VIEW -d http://[::ffff:127.0.0.1]:6319/__wrap.html org.mozilla.firefox` exit 0.

## Step 0: wrapper load (s1.png)
Observed: wrapper loaded. Top line "secure=false subtle=undefined http://[::ffff:7f00:1]:6319/__wrap.html" (Firefox rewrote the host to [::ffff:7f00:1]). Iframe shows RisuTanium and an Input dialog "Set a password". Insecure context confirmed (secure=false).

## Step 1: password (s1-s8)
- Tapped field (540,1848), `input text devphone2b-tmp` (typed text visible in s2). Enter (keyevent 66) did not submit (s3). Keyboard-hide tap (843,2150) left the iframe white below the dialog (s4, s5); an outer-page swipe (540,1800->1000) repainted it (s6, OK visible). Tapped OK (540,1983): info "No saved data was found ... new empty profile" (s7), OK; wizard "Step 1 of 6 . Welcome" with language list (s8). I did not walk the wizard; scrolled to the bottom (s9: Start setup / Restore a backup / Skip setup) and used "Restore a backup".

## Step 2: .bin import (s9-s18, strip1.png)
- Pressed "feed lib485.bin to next file input" (290,360), then "Restore a backup" (540,1825). Output line "armed lib485.bin" (s10). Confirms, each answered YES (793,1983): "Restore from a backup? All current data will be lost." (s10); "Continue with the restore?" (s11); memory warning "saved data ... about 27 MB" (s12; output shows "fed lib485.bin 26806050"); "Your browser can't check whether another tab of this app is open..." (s13). Progress "Restoring a backup / Load the backup" (s14, s15).
- Home screen at ~10:33 (s16): "Characters (485)".
- "phases" pressed ~15 s after the home screen appeared (s17). The output line is wider than the screen; I scrolled it horizontally and read it in strips (strip1.png). Observed: a single ring entry, starting `[{"phase":"store2 clean-up: status=done deleted=0 batches=0 phase=recorded candidates=6 recorded-items=6 record=written clock-gap=5409 gcMarkMs=-","t":51051,"heapMiB":null}]`. No sha256, aead or gunzip line was present in that snapshot. Observation only; the 20 s idle wait the brief asks for was about 15-20 s here (borderline), and no later re-press of phases was done before the export.

## Step 3: .rtb export (s19-s28, strip2.png, strip3.png)
- Menu (108,757) -> Settings (220,1270) -> "Backup & Files" (285,1608) (s20-s22). This screen lists: Save Backup Locally, Save RisuTanium Backup (.rtb), Save Partial Backup Locally, Load Backup Locally, Load Internal Backup, Export Save as Dataset, Clean Up Unused Files. There is NO "Encrypt with a password" control and no password prompt on this path. The settings-shell "Make a backup" sheet with the encrypt option (BackupChooserSheet.svelte, strings settingsShellDataEncrypt*) is not what this screen shows; I did not find a path to it. So no sealed export was made.
- Tapped "Save RisuTanium Backup (.rtb)" (540,1088): confirm "Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it..." YES (s23). Info "This browser cannot save the export as it is made, so it is held in memory until it is finished and then downloaded. A very large export may fail." OK (s24). Progress "Saving an .rtb backup" (s25). About 1 min later (s26): wrapper line "captured blob 28679473 type=application/octet-st..." and a Firefox "Download file? (28.68 MB) local-20261214.rtb" sheet; I tapped Cancel (493,1441) (no file saved), then the app's "Backup saved" OK (540,1983) (s27).
- "phases" pressed ~12 s after (s28). Newest snapshot read in strip2.png/strip3.png: contains an entry `"phase":"export rtb blocks worker=24 main=20 streams worker=0 main=0","t":261045` plus the earlier store2 clean-up entry (t 51051). No `aead worker=` line (the export was not sealed, so none expected).

## Step 4: restore of the last export (s29-s36, strip4.png)
- "feed last export" (918,360), "Load Backup Locally" (540,1438): confirms "Restore from a backup?" YES, "Continue with the restore?" YES, memory warning "about 83 MB" YES, "another tab" warning YES (s29-s32). NO password prompt appeared (unsealed file), so the WRONG-password-rejection leg was NOT RUN (nothing to reject). Progress "Restoring a backup" (s33), then the app reloaded into boot ("Reading your save 2 / 7", s34), then home with "Characters (485)" (s35, 10:44).
- "phases" pressed ~10 s after (s36). Newest snapshot (t 415300, strip4.png) holds only store2 clean-up entries (phase=young/recorded...), no restore-phase, aead or sha256 line. The restore reload reset the iframe, so the ring appears to start fresh (interpretation).

## Criteria status (observed, not judged)
- worker>0 AEAD on export and restore with no reason=: NOT OBSERVED (export was unsealed; no aead line on export or restore).
- restore completes: observed for both the .bin (485 characters) and the unsealed .rtb (485 characters).
- wrong password rejected: NOT RUN (no password prompt).
- .bin sha256 note: not seen in the one snapshot read after import.
- Rows not run: sealed export, sealed restore with wrong then right password (no UI path found on this screen).

## Cleanup
`shell am force-stop org.mozilla.firefox` exit 0; `reverse --remove tcp:6319` exit 0; `reverse --list` empty (exit 0); net-status end: wifi_enabled=off associated=no validated=no. Server on 6319 untouched; no files pushed; the Firefox download was cancelled (no .rtb saved).

## Interpretation (kept apart, unverified)
Firefox accepting [::ffff:127.0.0.1] works as an insecure-origin route. The "Backup & Files" screen reached via Settings in this MEASURE build lacks the password option; the sealed path may sit behind another entry or flag.
