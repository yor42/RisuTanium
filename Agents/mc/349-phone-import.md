### MC-9000 — #349 phone import batch: the pinned APK was reused instead of rebuilt, 2026-12-07

- Tag: orchestrator ruling in the #349 phone import ticket session (not a maintainer decision). Date: 2026-12-07. Related: `Agents/Findings-2026-12-07-phone-import-349.md`.

**Ruling.** The batch ran on the release APK already pinned by the previous phone batch (device `base.apk` SHA-256 `f174781e...618c`, checked with `apk-readback --expect-sha256` at the start of every run), because `git diff` from its source commit to origin/main touched only `docs/` and `Agents/`. The `android-build` lease was not taken. Every row is therefore a statement about that APK, which holds the same application code as origin/main at the time.

### MC-9001 — #349 phone import batch: rows that name PC or already-answered work are marked, not re-run, 2026-12-07

- Tag: orchestrator ruling, adopting the row inventory. Date: 2026-12-07.

**Ruling.** DV-S8-1, DV-S8-3, DV-S9-2 and DV-S9-3 are PC rows (Tauri desktop, Node server page, PC Chrome), not phone rows; DV-S8-3 and DV-S9-2 are STALE (answered 2026-11-21) and DV-S8-1 and DV-S9-3 stay NOT RUN for the PC batch. #260 CharX timing and Back on the .rtb password prompt are STALE with the earlier verdict lines named in the inventory. DV11 was run once before, so this batch re-ran it narrowly rather than marking it NOT RUN.

### MC-9002 — #349 phone import batch: restore fixtures for the page file chooser go to the app files folder, 2026-12-07

- Tag: orchestrator ruling from run evidence (not a maintainer decision). Date: 2026-12-07.

**Ruling.** The guard `file-chooser` verb reads the file through the page; a file in `/sdcard/Download` gave `NotReadableError`, a file in `/sdcard/Android/data/io.github.yor42.risutanium/files/` loaded. The restore flow has two web confirms before the chooser opens, so the verb must point at the second confirm's YES. Open-with and picker routes still need the file in `/sdcard/Download` after `touch` and a `MEDIA_SCANNER_SCAN_FILE` broadcast, and a `content query` check that the row exists; without it the picker does not list the file and `pick` writes PICK-LOCK. Every pushed fixture is removed by exact name.

### MC-9003 — #349 phone import batch: open-with and queued intents stand in for a multi-share only as an approximation, 2026-12-07

- Tag: orchestrator ruling. Date: 2026-12-07.

**Ruling.** There is no `am` route to `SEND_MULTIPLE`, so DV-7, DV-8 and DV-S13-3 were run as two single VIEW intents; they are recorded as approximations, not as the true share. The wording the DV-8 row names ("refused as not alone", "photo is not a card") was not seen: in one order the confirm was followed by "Something is still running ... the backup was not loaded", and in the other a restore confirm was offered for the .bin behind a photo. The maintainer decides whether the approximation closes the rows.

### MC-9004 — #372: the TalkBack diagnostic did not observe a 취소 button, 2026-12-07

- Tag: orchestrator ruling, within the maintainer ruling of 2026-11-28 (Stage 0 diagnostic only). Date: 2026-12-07.

**Ruling.** On the Note 9 with TalkBack and tbdriver, two reps with a 519 B synthetic card showed the import finishing in under about 1 s; the a11y focus was empty at every sample and no 취소 string appeared in the events. The miss "focus does not move to 취소" was therefore not reproduced on a visible 취소. No fix, bridge or announce-only choice is made here; the issue stays open for a slower import or a human tap.
