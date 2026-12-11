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
