# #2847 Note 9 timing rows DV-2847-1 and DV-2847-2, 2026-12-24

Maintainer choice 2026-12-24 (AskUserQuestion in this session): timing rows only, one Note 9; the #1716 DR1/DR2 meter rows are not rerun because the release code is unchanged.

Build: MEASURE release build of `claude/parity2847` 8fd8768fb (`build-apk.ps1 -Kind release -Measure` from an isolated detached worktree), unsigned SHA-256 `1EF161B7E507B428F0C1958E25EC4C6CC1CA140E11E2D5574FB8A9F013DB6FA9`, test-signed `6B4E635501AF7684E785EDBBA28D27CEE78ABEADC0C9A2914DABD876C37B534A`; MEASUREMENT build, not for the release key. Device: Note 9 phone 1 (SM-N960N, serial ending `7ece`), Android 10, WebView 156.0.8078.47, Korean UI, Wi-Fi off (net-status start and end). Lease `p2847-n9b`, one device-runner subagent (dispatch `2847-dev-2`); thermal CPU 30.5 to 32.4 C, no cooling device active.

Fixture (synthetic): character L ("LuaHold") with one `triggerlua` trigger whose `onButtonClick` does `count = (count or 0) + 1`, keeps a 48 MiB string in a global and writes chat var `n`; its first message has a `risu-btn` Tick button and shows `n`. Character N ("NoLua") has no triggers. No LLM call. Imported through the app's character import with the guard file-chooser route. Driver: one scripted CDP sequence, `__risuLuaMem.linearBytes()` read by value every 30 s (number while the Lua factory exists, `null` after a release), PSS from `meminfo-snapshot.ps1`. Raw records outside the repository: `%TEMP%\parity2847\dev\run2-device.jsonl`, screenshots `shots-device2\`.

| row | observation | result |
|---|---|---|
| DV-2847-1 hold | Tick 1: n=1, linearBytes 101,974,016. 25 polls over 12 min in L's chat, all 101,974,016, none `null`. Tick 2: n=2 (globals kept). | PASS |
| DV-2847-2 leave | Left to N's chat at T1+2.4 s (T1 = end of Tick 2). Polls non-null up to T1+9.97 min; first `null` at T1+10.05 min (window 9.5 to 11 min: grace tick after the hold, as designed). Re-entry: L's chat, Tick gives n=1 (globals started over), working engine, 0 console errors. | PASS |

Soft reading (MC-7895, not a pass line): sandboxed renderer TOTAL PSS 278,601 KB at T1+30 s and 283,664 KB at first-`null`+120 s (+5.0 MiB, no fall), with no forced GC; the app process fell 215,956 to 202,724 KB. #1716 measured the return of the same release code with a forced GC (DR1, median 68.0 MiB on its 64 MiB card) and an 18.3 MiB natural fall once (DR3, n=1); this run shows the natural return within 120 s is not reliable. Not investigated further in this ticket.

Attempt 1 (`2847-dev-1`, lease `p2847-n9`) stopped during import before any row: the driver's result-card OK click did not close the card on the phone. The driver now presses it with a CDP tap when it stays open (PC dry run passed, Korean UI). That attempt met INSTALL_FAILED_UPDATE_INCOMPATIBLE, handled by MC-3874 (one uninstall, reinstall of the pinned APK). Both leases ended through the reset helper's `end` with the end census equal to the baseline.
