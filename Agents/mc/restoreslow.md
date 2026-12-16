### MC-12220 — #1825: guard file-chooser cap and the app-files route for the restoreslow device runs, 2026-12-16

- Tag: maintainer decision (AskUserQuestion in the restoreslow session, three asks). Date: 2026-12-16. Related: #1825, MC-10710, `Agents/Findings-2026-12-16-restore-slow-450k.md`.

**Ruling.** After two counted failures of the guard's `file-chooser` verb in one `--state` file (caused by a brief that named the wrong control), the maintainer allowed (1) one more attempt with a fresh state file, (2) one small-file probe, then (3) one more attempt with a fresh state file on the app-files route (`/sdcard/Android/data/io.github.yor42.risutanium/files/`), because `/sdcard/Download` is unreadable by the page (`NotReadableError` for a 4.4 GiB and a 175 MiB file). Each was one attempt, disclosed in the findings; no standing permission to open a fresh state after the cap.

### MC-12221 — #1825: restore speed measurement is a finding, not a defect ticket yet, 2026-12-16

- Tag: session ruling (measurement session, no product decision). Related: #1825, MC-12220.

**Ruling.** The .rtb restore copy phase on the Note 9 (draft 0.1.1 APK, synthetic 451,832-asset backup) ran at 7.4 MiB/s falling to 5.65 MiB/s with the page in front, and stalls completely with the screen off or the app backgrounded. The Fold 7's 0.2 to 0.4 MiB/s is therefore not reproduced by file count; the screen-state hypothesis is proposed as a follow-up ticket text in the findings, not filed.
