# #1624 stage handoff: T0b cold-gap and idle-task attribution

PR "Closes #1624". Base origin/main 8a842082e. Documentation only; no application code changed.

- Done: `Agents/Findings-2026-12-09-1619-cold-gap.md`. It has the cold-vs-warm split on the device clock (phone 2, T0a MEASUREMENT APK, n=5 cold with atrace and logcat, n=5 warm), the pre-document breakdown, and the idle-task attribution with a quiet-window check. MC-9770 and MC-9771 are in `Agents/mc/1619-t0b.md`.
- Result: the gap is about 0.71 s, not 1.4 s (cold intent to `loadedStore-set` 2579 ms, warm 1867 ms). About 0.46 s falls before the document (mostly platform: fork, bind, WebView provider and Chromium init) and about 0.24 s inside it (module graph +151 ms, update check and plugins +66 ms). The 2 s idle task is `netScan`; it backs off to 30 s after 60 s quiet.
- Next stages: T1, T2, T5, T6 and the #1287 restatement use the MC-9770 anchors. The proposed follow-ups are in the findings' lever table, ranks 3-5: start-path marks (Tier 1), earlier WebView start (Tier 2, after the marks), and a cheaper active-cadence `netScan` (Tier 2, low priority). Lane A decides whether to file them.
- Device rows: ran on phone 2 under lease r1624-phone, released clean. None owed.
- Leftovers: phone 1 not measured; build 14 commits behind main (no store2 or src-tauri change); minified idle-task callees not mapped to source.
