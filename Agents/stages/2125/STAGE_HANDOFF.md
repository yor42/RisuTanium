# #2125 stage handoff: Note 9 A/B of the .rtb restore (E1, E2 reduced, E4)

Refs #2111, refs #2124; closes #2125. Docs only (no application code). Branch `claude/ab2125` from `origin/main` `01ae0f6c1`.

**Done.** `Agents/Findings-2026-12-17-restore-ab-note9.md` (measurements, labels, device rows, verdict, next-ticket table), `Agents/mc/2125.md` (MC-12350 to MC-12355), this file. Raw evidence: `%TEMP%\risu-b715\ab2125\<run>\` (series.jsonl per run, results, screenshots; not committed).

**Result in three lines.** (1) Picker (`content://`, file in Downloads) source reads cost 36 to 43 ms per slice against 3.5 to 3.7 ms for a path File in the app folder, 3 slices per entry: 9.4 to 9.5 files/s against 82 to 89 files/s on the same shape (20k x 89 KiB), B/A = 0.11 to 0.12 (acceptance bar 1/3): H1 confirmed for the picker route on this Note 9; every other stage is the same; route and location are not separated (arm C not possible); 50k first versus last tenth 0.74 versus 0.73 MiB/s. (2) The keep-alive service and its notification run during a restore, and a real stall of about 120 s (after 60 s at 60% speed) still happened in a 3-minute screen-off window; the card's counter text froze for 165 s but is a display lag (the page's `entry` count kept rising), which also weakens F16 section 5 and RS-3. Wake locks not examined; the sampler's own dumpsys reads overlapped the onset. (3) The estimate dialog's lower bound is 2.5 to 2.7x above the measured time on the path source and 3.6 to 3.9x (20k) and 5.4x (50k) below it on the picker source.

**Next.** T3 read-ahead (Tier 2, critical contract: designer plan, Gate 1, `opus-reviewer`; bar: files/s on the picker route at least 5x arm B and within 30% of arm A); T4 option A (screen-on flag and up-front line; maintainer product decision via AskUserQuestion); T5 after T3; E3 on the Fold 7 (maintainer-run, synthetic file) for the 0.2 to 0.4 MiB/s start. Not run: E2 at 200k, arm C, a stall with the app in the background on this build, wake-lock examination.

**Open on the phone.** Note 9 phone 1: the app window showed a blank dark frame after arm C's Back from the picker (not diagnosed), then the end helper ran `pm clear` on the app (MC-12355), so the app is empty; fixtures removed; lease released; Wi-Fi off. The installed build is the signed MEASURE APK of `01ae0f6c1` (test key), not the release build.

**#2124 acceptance.** Met for what this session can check (section 12 of the findings); closing it is the maintainer's or lane A's call.

**Gate 2.** A fresh `doc-verifier` checked 30 claims (15 verified, 15 corrected; the blocking one was the E4 stall reading, rewritten from the page's own entry count); every correction was applied. Report: `%TEMP%\risu-b715\ab2125\g2-report.md`.
