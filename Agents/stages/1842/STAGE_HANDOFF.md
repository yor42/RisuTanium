# Stage handoff: #1842 device batch B2+B4, 2026-12-11 (docs only)

PR from `claude/1842`, "Refs #1842" (not every row ran). Findings: `Agents/Findings-2026-12-11-device-batch-b2-b4.md`; decisions `Agents/mc/1842.md` (MC-10820..10822); raw run results `Agents/Findings-2026-12-11-device-batch-b2-b4-<run>-raw.md`.

## Completed
- One normal release APK of origin/main `d1daf57d2`, one Note 9 phone 1 lease, ended clean. B2: 8 rows (B2-2 This chat sheet PASS; B2-4 persona DV2 PASS with #1839 PARTIAL; B2-5 X1 emotion PASS; B2-1 Studio keyboard, B2-6 D4 PARTIAL; B2-3 W5 NOT RUN; B2-7 D6 NOT REACHED; B2-8 #1838 attribution OBSERVATION); B4: #289 cut-off PASS, parked dialog PARTIAL (Save as .txt not run), DV1 PARTIAL, DV2 INCONCLUSIVE, #296 DV4 PASS by counts, DV2 PARTIAL, DV1/DV3, DV2b and the streamed leg INCONCLUSIVE, several NOT RUN by design.

## Changed files
All new: the findings file, five raw run files, the B4 source notes, `Agents/mc/1842.md`, this file. CI skips `Agents/**`; no CI-covered file imports them.

## Unresolved
- Proposed follow-ups D1..D7 (findings): persona label lag (attach to #1839), the streamed leg was inconclusive (mock stream outlasted the hide; rerun), stale toast live region, a text-free native-post log line, mock flags, empty emotion box, #1838 lead (`content-visibility: auto` height estimate).
- Open rows: W5, D6, #296 streamed leg C4c (rerun), B2-6 distance spread (maintainer), B2-4 chat-2 own persona, #289 DV1 reconcile-vs-live, DV2, DV5, DV6, "Save as .txt", #296 DV5a/b/c, DV6, DV7.
- No `device --claim` recorded. The phone was left with the 4D97AC2A test-signed build (the app data was cleared by the end helper).

## Next
Lane A decides the follow-ups and whether a second window runs the open rows. Raw screenshots and helper scripts: `%TEMP%\risu-1842` (scratch).

## Second window (devphone2, 2026-12-14)

Branch `claude/devphone2`, PR "Refs #1842, #1867, #1932" (docs only). Findings: `Agents/Findings-2026-12-14-devphone2.md`; decisions `Agents/mc/devphone2.md` (MC-11750..11752); raw results `Agents/Findings-2026-12-14-devphone2-<run>-raw.md`.

- Ran on Note 9 phone 2, two release builds of origin/main `8ca3aeb8b` (normal and the #1932 scratch variant), ended clean.
- B2: persona DV2 PASS with chat 2's own persona and #1839 not reproduced; D4 PASS (loads at about 1.08 screens, near the formula's 737 to 788 px with an assumed 600 ms load time; one no-load stop at 747.8 is below the formula for the sampler's speed, INFERENCE); D6 NOT REACHED again; W5 NOT RUN again; D2 attribution evidence for #1838 (67 events, 240 px estimate versus 1656 to 1700 px).
- #1867: native posts once per send with notifications ON (logcat line) and the live page also applies the reply while hidden; notifications OFF: page did not apply while hidden (one rep, differs from the 2026-12-12 observation).
- #296: DV1/DV3 native post confirmed; DV2b (real mid-body drop) and hide-then-fail pass with one request and no retry.
- #1932: leave flush isolated by the variant; V1 HOME, V2 HOME after Back, V3 screen off all kept the memo, the visible-force-stop control lost it: PASS.
- Still open for #1842: W5, D6, #289 DV1 reconcile versus live, DV2/DV5/DV6, "Save as .txt", #296 DV5a/b/c/DV6/DV7. Lane A decides the closures and whether P1 to P3 are filed.

## Third window (devphone2b, 2026-12-14)

Branch `claude/devphone2b`, PR "Refs #1842, #349" (docs only). Findings: `Agents/Findings-2026-12-14-devphone2b.md`; decisions `Agents/mc/devphone2b.md` (MC-11780..11783); raw results `Agents/Findings-2026-12-14-devphone2b-run<id>-raw.md`.

- Phone 2, the reused normal APK (origin/main `f22212f84` has the same app code as `8ca3aeb8b`) and one MEASURE + measure-feature APK; ended clean.
- #289: DV1 reconcile path reached by `Page.reload` (new page places the reply once, one request), DV2 order terminal, marker (+0.29 s), record absent (+0.9 s), a kill after the apply (about 300 ms after terminal) loses and duplicates nothing, DV5 cold character gets the reply once, "Save as .txt" byte-equal through the guard-driven Save sheet. DV6 not run (policy).
- D6: 7 OS flings, load always before 0 (min scrollTop 1,699); the 200 to 600 band was unreachable. W5: soft numbers recorded (N10000 janky 86% by gfxinfo, rAF median 16.7 ms).
- devbatch: #1812 module open PASS, #1810 `.rtb` and `.bin` download PASS, R57 pack colours before the chat root PASS (soft), #296 DV2b notice text "Reply failed" / "Replied" read in the shade.
- Plain HTTP: `0.0.0.0` and `[::ffff:127.0.0.1]` via `adb reverse` give a non-secure context; #1798 sealed export `aead worker=28 main=1`, restore `aead worker=81 main=2`, wrong password rejected: PASS. #1795 D3 sha256 note not observed (fixture may hold no asset of 64 KiB or more).
- Not done: DV-s5h (counters 0/0/0 on a visible page), #1786 `side.iris` (no UI route for the old fixture), #276 DV11 notice (not reached), R10 struck (fixtures exist; devphone1 ran it), phone 1 left `needsReset` by my lease slip (MC-11783).
- Next: lane A decides P4 to P7 (findings) and the #1842 closures.

## Fourth window (devphone2c, 2026-12-14)

Branch `claude/devphone2c`, PR "Refs #1842, #349" (docs only). Findings: `Agents/Findings-2026-12-14-devphone2c.md`; decisions `Agents/mc/devphone2c.md` (MC-11850..11856); raw results `Agents/Findings-2026-12-14-devphone2c-run<id>-raw.md`.

- Phone 2, the two APKs of window 2b (app code of origin/main `67ffdacd5` is identical), ended clean.
- T01, T02 (This chat sheet) and T07 were already answered by PR #1858 (B2-1 PARTIAL accepted by MC-1520, B2-2 PASS, B2-5 PASS): not re-run, the #349 tracker text lags.
- #276 DV11 notice: PASS (the row's force-stop leg is unchanged). A synthetic `.rtb` with one flipped byte in an asset entry stops the restore at the copy with "damaged or incomplete" plus the `rtbRestoreCopiedKept` sentence (R4, empty profile; a populated profile was not tested).
- #1709 DV-s5h: DIAGNOSED. The put counters work (91 calls / 4,526 units on a visible 500-character import), a single edit is below the 59-unit bulk threshold, and no code path makes a hide request a save; the row needs a reword.
- #296 (a PR): DV5b PASS (Stop on the app's own notification card prevents the post; a new send posts once; maintainer allowed the taps), DV5a not stageable (3 attempts, race lost), DV5c undefined, DV7 and #289 DV6 by design.
- #1795 D3: NOT RUN; source shows a `.bin` import never hashes, the note needs a card or module import with a 64 KiB to 16 MiB asset on a plain-HTTP page.
- Open question P8 (restore rejected after `pm clear` without `install -r`), P9, P10 in the findings; lane A decides the tracker edits and the follow-ups.
