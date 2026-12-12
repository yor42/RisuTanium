# Owed Note 9 device rows on merged code: inventory (2026-12-12)

STATUS: COMPLETE for the named tickets; PARTIAL for the #349 comment rows of 2026-11-22/27 (marked UNCERTAIN). Read-only. Snapshot: origin/main `6fbd439b9` (21:16 on 12-12). Sources are repo files in worktree `.claude/worktrees/devbatch-1212` plus `gh ... --repo yor42/RisuTanium` (issue state) and `git log origin/main`. No device run, no runtime check. Abbreviations: F-B1 = `Agents/Findings-2026-12-11-device-batch3-b1.md`; F-B24 = `Agents/Findings-2026-12-11-device-batch-b2-b4.md`; F-TRI = `Agents/Findings-2026-12-11-349-triage.md`; H-N = `Agents/stages/N/STAGE_HANDOFF.md` (or the named STAGE_*). "Platform" is Note 9 unless PC.

## REFUTED PREMISES (read first)

1. Merge state: every ticket in the brief is merged on origin/main (verified by `git log origin/main --grep claude/N`): #1831 (#1878, records), #1842 (#1858, records), #1863 (#1873), #1845 (#1883), #1805 (#1888), #1807 (#1911), #1810 (#1912), #1812 (#1915), #1802 (#1891), #1874 (#1880), #1743 (#1931), #1808 (#1930), #1809 (#1939), #1875/#1876 (#1938), #1786 (#1934), #1795 (#1933), #1726 (#1940), #1740 (#1796, final #1947), #1868 (#1929), #1899 (#1909), #1634 S-A..S-E (#1889, #1914, ...), #1709 S4/S5/S6 (#1887, #1921, #1924). Stale handoffs: H-1743 says "uncommitted, nothing pushed" and H-1809 says "PR open, not merged"; both are merged (#1931, #1939). #1876 has no stage dir; its row is in H-1875.
2. #1831, #1842, #1843, #1859, #1860, #1867, #1932 and #349 are all still OPEN. #1831 and #1842 had their record PRs merged ("Refs"), not closed, so they stay the owner of residual rows. #1843 (B3) has no findings file at all: nothing of B3 has run. #1863 issue is also OPEN although #1873 merged.
3. #1867 says it "needs the mock-openai mid-body flags below": the issue body names none, and `Agents/Tools/device/mock-openai.mjs` has no mid-body flag. Its flags are `--port --delay-ms --chunk-delay-ms --fail-every --seed --reply-bytes --chunk-bytes --tool-call --tool-args --log --pid-file`. A hidden-while-streaming leg is possible with the existing `--chunk-delay-ms`/`--chunk-bytes` (F-B24 D2 names `--chunk-delay-ms 1000` with a 30 s hide). Only DV2b (drop mid-body) needs a missing `--drop-after-bytes` (F-B24 D5).
4. #1860 needs "a reported-usage reply": grep of `mock-openai.mjs` finds no `usage` field in any reply (the only `usage` hits are the CLI help function). The mock needs a tooling extension before R30 can run. (observation; the page's cap logic was not read.)
5. F-TRI line 78 says #1740 D1/D2 "are not #349 rows"; correct, they are #1831's rows. #1831's own list of "#1718 D-2 retest" has no row text of its own: TODO(evidence); the only D-2 evidence is F-B2 `Findings-2026-12-11-device-batch2.md` (CHUNK and OK_CONTROL INCONCLUSIVE).
6. B1 was built from `d1daf57d2`, which does NOT contain #1634 S-A (11:05 12-12), #1709 S4 (10:37), S5, S-D (14:22), #1786, #1795, #1726 or #1740's final fix (#1947, 21:13). So B1's S-C/S-E numbers are pre-S-A/S-D, and B1's #1740 D1 numbers are a clean pre-#1947 baseline.

## ROW TABLE

Status legend: OWED, PARTIAL-residual, DONE-on-record, NOT-DEVICE (decision, unit test, or host/PC check). Build: M = `-Measure` release (test-signed, as B1 and the #1740 baseline), RS = `-Kind release -Measure -MeasureFeature` (bench handle, as #1726/#1709 runs), N = normal release, D = debug APK (run-as, `FORCE_LEGACY_BRIDGES`). State groups are defined in "Suggested rounds".

### A. The open device-batch tickets

| Row | Source | Exact row text (short) | Plat | Needs | State | Status | Dupe-of |
|---|---|---|---|---|---|---|---|
| R01 | #1831 T27 DV11; F-B1 "Rows to rerun" | "DV11 partial-copy state: needs a kill before the asset copy completes" (kill at 4 s on debug still found all 514 assets in place) | N9 | D build (run-as listing; release refuses run-as), F2.rtb (250,907,524 B, 500 chars), kill earlier than 4 s or slower copy | S-RTB | PARTIAL-residual (observation PASS: no tmp files, no half names, old profile intact; r1b/r4b/r4c) | |
| R02 | #1831 "#1634 S-C restore rows" rerun; F-B1 | "Restore at real size again for the worker routing and memory figures, with W/M/W2 on a cooled phone and the ring history poller from the start" (knob `risu-measure-rtb-block=main`) | N9 | M build of main after S-A/S-D/S4; F2.rtb; thermal gate; poller before YES | S-RTB | OWED (S-C restore PASS pre-S-A: W 27.2 s, M 30.6 s, W2 32.5 s YES-to-Home, ring `worker=38 main=13`) | R11 S-A row (#1634 H-SA) |
| R03 | #1831 #1634 S-E; F-B1 | "Sealed export and sealed restore at real size (S-E), with the maintainer at the phone, a poller running before Start, and the date-based default name read from the dialog" | N9 | M; maintainer taps Save (MC-10451); F2 library | S-RTB | OWED (export NOT RUN: dialog idle 10 min; sealed restore small golden `v1-sealed-small.rtb` PASS r3h) | |
| R04 | #1831 T33 DV-S8-2 step 2 | delete exported file during assets phase must fail | N9 | - | S-RTB | DONE-on-record (F-B1 r3f PASS; final failure text verified) | |
| R05 | #1831 plain-HTTP Chrome row (#1798/MC-10406) | "sealed export and restore, read 'aead worker='" on plain HTTP | N9 | Chrome reaching app on a non-secure LAN origin; guard form for it; Wi-Fi off rule blocks it | - | OWED-BLOCKED (F-B1: 127.0.0.1 is a secure context; infeasible with current guard) | = H-SE row = #1795 D3 (Note 9 plain-HTTP, import with assets, page stays responsive, keys match) |
| R06 | #1831 #1740 D1; #1740 "Not done" | "No device re-measure of the task after these fixes" (Home first-mount task; expected 310-370 ms INFERENCE) | N9 | M plain `-Measure` (as B1), 6 cold starts profiled/unprofiled, 500-char library; scripts `cold1731.ps1`/`attach282.mjs` | S-RTB (500 chars, F2) | OWED. Baseline in F-B1: loadedStore-set long task 532/509/512 ms profiled, 443/453/450 unprofiled (phone 2, d1daf57d2 which lacks #1947) | |
| R07 | #1831 #1740 D2 (b),(c) | "(b) rail, (c) remembered rail scroll" | N9 | landscape or emulated width; `user_rotation=1` reverted to 0 at each launch | any | OWED (NOT RUN: landscape not obtainable). (a) portrait relaunch and (d) Hybrid remembered: DONE-on-record PASS | |
| R08 | #1831 #1740 D2 (a) | empty flash between 1 and 3 s after relaunch | N9 | frame capture 1-3 s | any | PARTIAL-residual ("frames between 1 and 3 s were not captured"); fold into R06 | R06 |
| R09 | #1831 #1762 D4 crash-record view | crash-record view of `bridge=legacy`/`bridge=listener` | N9 | D build; crash record screen location unknown ("not located") | S-DBG | OWED. (marks `bm=L`/`bm=G` DONE-on-record PASS, F-B1 r4a) | |
| R10 | #1831 #1718 D-2 retest | "#1718 D-2 retest" (runaway Lua cards: notice about 5 s after send) | N9 | M; `runaway1718.bin`, HEAVY1462 `risu1715.bin`; mock | S-HEAVY | OWED (B1 NOT RUN; 2026-12-11 batch2: SYNC/ASYNC PASS, CHUNK/CHUNK_SIBLING notice timing INCONCLUSIVE, OK_CONTROL INCONCLUSIVE). Behaviour since changed by #1802 | |
| R11 | #1634 S-D (H-SD) and S-A (H-SA) | S-D: "485-character .bin import (longest main-thread block before and after), `bin gunzip` and `save gunzip` MEASURE notes, module worker loading under the app CSP". S-A: ".rtb export and restore time and the longest main-thread block, before and after" | N9 | M; 485-char .bin (`m2-mix18k.bin` or regenerate); before arm via the same knob `risu-measure-rtb-block=main` (BLOCK_MEASURE_KEY covers gunzip; S-A has no knob, use B1 r1c numbers as before) | S-RTB | OWED (S-A part dupe-of R02) | R02 |
| R12 | #1831 #1793 DV-back1 | Back handling Utility/preset editor/chat/Home | N9 | - | - | DONE-on-record (F-B1 r2c PASS B1-B4; PR #1943) | |
| R13 | #1842 B2-3 (T03 W5) | "drag smoothness (optional perf)" | N9 | N/M, N10000 chat | S-SCENE | NOT RUN twice; F-B24 proposes POST or drop (soft bar) | |
| R14 | #1842 B2-6 (T11 #205 D4) | "load begins about one screen early" | N9 | - | - | NOT-DEVICE (PARTIAL: 1.1 to 1.9 screens; maintainer decides if the spread is acceptable) | |
| R15 | #1842 B2-7 (T11 D6) | fast fling from a short window may still hit the top | N9 | - | - | NOT-DEVICE (NOT REACHED; F-B24 proposes accepting as unobservable by CDP flings). D3/D7 unobservable by sampler, real finger | |
| R16 | #1842 B2-4 (T04 DV2) | "chat 2's tab still shows its own persona" | N9 | CDP, chat 2 with its own persona choice | S-SCENE | PARTIAL-residual (not exercised; DV2 otherwise PASS; #1839 not reproduced) | |
| R17 | #1842 #289 DV1 (reconcile vs live) | "the row's 'page could not receive it' state was not produced" (a hidden live page applies the reply itself) | N9 | way to make the page unable to receive (freeze/OS kill after send); N build | S-SCENE | PARTIAL-residual | R21 (same mechanism) |
| R18 | #1842 #289 DV3+DV4 "Save as .txt" | button of the parked-reply dialog | N9 | system picker, no CDP route: maintainer hand | S-SCENE | OWED (all other legs PASS) | |
| R19 | #1842 #289 DV2, DV5, DV6 | consume-after-commit kill; cold restore; unreadable record | N9 | would need hand-edited app state (prohibited) or fault injection | - | NOT-DEVICE (unit-tested per F-B24; DV2 INCONCLUSIVE, DV5/DV6 NOT RUN) | |
| R20 | #1842 #289 cut-off leg | new leg | N9 | - | - | DONE-on-record PASS (C3) | |
| R21 | #1867 (B4 D2); F-B24 #296 DV1/DV3, C4c | "Re-run with a streaming mock reply that ends while the app is hidden to see whether the native side owns the reply" | N9 | N or M; mock `--chunk-delay-ms 1000` (or `--chunk-bytes` large) with a 30 s hide; Response Streaming ON; page not frozen (visibilityState hidden, CDP alive) is the limit | S-SCENE | OWED | R17 |
| R22 | #296 DV2 / DV2b | "Silent" and text "Reply failed" not verified (DV2 PARTIAL); transport failure mid-body (DV2b INCONCLUSIVE) | N9 | mock `--drop-after-bytes` (does not exist), `--fail-every` answers before delay | S-SCENE | OWED, blocked on tooling (F-B24 D5) | |
| R23 | #296 DV5b, DV5a/c, DV7 | Stop via notification; sub-500 ms races; microsecond window | N9 | shade is off limits as evidence; fault injection | - | NOT-DEVICE / by design NOT RUN | |
| R24 | #296 DV4 opt-in off; #289 DV3/4 other legs; #296 DV2 counts | - | N9 | - | - | DONE-on-record (C7 PASS counts; C1b etc., F-B24) | |
| R25 | #1843 T17 (#214/#261) | "Multi-boot check of the startup asset sweep, including the 25-hour wait" | N9 | M; `assets20k.bin` (20 chars, 20,026 assets) re-imported (profile gone); two lease windows 25 h apart; boot 2 and the 25 h leg | S-A20K | OWED (F-TRI T17; boots 0 and 1 DONE per `Findings-2026-12-07-phone-storage-349.md` R1). Data-lifecycle contract (MC-350) | |
| R26 | #1843 T21 (#217) | "Slow chat opening re-measure incl. a CSS-heavy card (threshold MC-2175)" | N9 | M; heavy-chat and N10000 fixtures; thermal dual gate | S-HEAVY | PARTIAL-residual (warm series DONE; cold counts below 5, cold N10000 NOT RUN). #1818/#1828 are closed; their findings do not name #217 | R48 (cold chat open) |
| R27 | #1843 T23 (#264) | "Warmth re-test on a long chat with the mounted-message cap (also after #205 D1-D7)" | N9 | M; matched control chat (>= cap messages, no scripts) not obtained before; run after B2 residuals | S-HEAVY | OWED (three arms ran; no matched control) | |
| R28 | #1859 (#1581 S5 DV1 persisted) | "after a pre-S5 Android profile is upgraded to the S5/S6 build, launching and visiting the library must leave `lastHomeMode` unwritten in the store2 config unit; presence after a pill switch (positive control)" | N9 | D build `run-as` read of store2 (location not verified) OR host reader of an exported backup; pre-S5 APK (217067de4) then upgrade, same signing key (D over D) | S-DBG | OWED (screen+counts half PASS; absence inconclusive) | |
| R29 | #1860 (MC-10639) | "A Utility cap question raised while Utility is closed and Home is mounted appears over Home" (Continue resumes, Stop ends) | N9 or PC | mock `--tool-call` + reported-usage reply (mock lacks usage) + low cap; workspace conversation; go to Home before the cap round | S-UTIL | OWED, blocked on mock extension | |
| R30 | #1932 | "T2-UI-D2 ... memo leave-flush isolation: a variant that disables the blur and 1 s idle commits so only registerLeaveFlush can save" | N9 | variant build or CDP-level override (no existing knob found: registerLeaveFlush callers are `characterMetaMemo.ts`, `saveOnHide.ts` and others; list of `risu-measure-*` keys has no memo key); force-stop within the idle window in one guarded call right after HOME | S-SCENE/any | OWED, low priority (issue says not blocking 0.1.1) | |

### B. Rows from merged-ticket handoffs and PR bodies

| Row | Source | Exact row text (short) | Plat | Needs | State | Status | Dupe-of |
|---|---|---|---|---|---|---|---|
| R31 | #1863 (#1873) H-1863 | "Back tappable (`elementFromPoint` at its centre is Back), header stays put while the body scrolls, allowance chip visible and wrapping" at 360 and 411 px | N9 | N/M; 360 px needs `wm size`/density emulation (not verified allowed); chip needs a live allowance (MC-7852) | S-UTIL | OWED | overlaps R33 step 1 |
| R32 | #1845 H-1845 | "History open time tap-to-total-visible, expecting near the 200-row figure (about 350 ms); Show more taps draw the next 50 without a stall; Delete all and filter still act on all 5000" | N9 | M; 5000-conversation `.rtb` from `Agents/Tools/save-gen/utility-conversations-rtb.harness.ts` (baseline 5000 rows: 3616 ms open, 4051 ms after relaunch) | S-UTIL | OWED | |
| R33 | #1805 H-1805 (1) | "Cold open Utility from Home, PlusSheet and MainMenu: screen appears with no blank flash beyond the first chunk load; header (#1873) intact" | N9 | N/M; cold start per entry | S-UTIL | OWED | R31 |
| R34 | #1805 (2) | hardware Back inside Utility returns as before, first open and repeat open | N9 | adb KEYCODE_BACK | S-UTIL | OWED (B1 DV-back1 PASS was before lazy Utility) | R12 |
| R35 | #1805 (3) | "Offline or blocked chunk: Utility closes, error alert shows, Home usable (needs a build with the chunk withheld)" | N9 | chunk withheld: special build, or CDP request blocking (UNCERTAIN whether it reaches the app asset protocol) | S-UTIL | OWED | R37 |
| R36 | #1807 H-1807 (1) | "Fresh install first launch: Welcome appears after at most one chunk load, restore/backup from Welcome still works" | N9 | `pm clear`/fresh state FIRST; M or N | S-FRESH | OWED | |
| R37 | #1807 (2) | "Chunk withheld at first launch: error alert plus 'Try again' button; after the chunk is available, the button reloads into Welcome" | N9 | chunk withheld (as R35) | S-FRESH | OWED | |
| R38 | #1810 H-1810 (1)(2) | "cold start, chat opens and a streamed reply renders; a .rtb/.bin export still downloads" | N9 | N/M; mock streaming; Save tap by maintainer for export | S-SCENE | OWED | R52 (first stream), R02 (export) |
| R39 | #1812 H-1812 | "open Studio from Home and from the chat sidebar; Back out of Studio; open a preset and a module from Studio" | N9 | Studio switch on (Settings > Accessibility) | S-SCENE | OWED | |
| R40 | #1802 DV-1802-1 | card with `onInput` then `error()`; send twice: both refused the same way (draft restored, no message), nothing crashes | N9 | M/N; synthetic card; mock | S-HEAVY | OWED | |
| R41 | #1802 DV-1802-2 | `listenEdit('editDisplay',...)` then `error()` plus an OK appending script; chat with 4 messages: text unedited on every render; note soft render time | N9 | synthetic card | S-HEAVY | OWED | |
| R42 | #1802 DV-1802-3 | DV-1802-1 card, edit its text to remove the error; next send runs `onInput`, no restart | N9 | synthetic card | S-HEAVY | OWED | |
| R43 | #1802 DV-1802-4 | OK control card after -1 and -2: sends complete, chat grows by 2, no toast | N9 | synthetic card | S-HEAVY | OWED | |
| R44 | #1874 MC-10893 | "a Note 9 warm open through the shell sidebar with the MEASURE `editDisplay` counter (#1818), expecting about 31 passes instead of about 62"; third pass on 4-8 rows (MC-10881) still unexplained | N9 | M (counter hook only in MEASURE); 31-row chat from #1818 fixture; a switch made while Settings/Studio covers the surface still costs 2 passes (known) | S-SCENE | OWED | |
| R45 | #1875/#1876 MC-11162 | "legacy screen (classic theme, group, waifu) warm switch through the legacy SideChatList with the MEASURE counter: new rows 1 pass, outgoing 0" | PC first, then N9 | M; legacy settings (new chat screen off, classic theme/group/waifu) | S-SCENE (legacy mode) | OWED | R44 |
| R46 | #1875 MC-11162 sub-rows | "a module or regex toggle re-renders once per row; a script soft redraw keeps the body; a Settings round trip with no change keeps the rows" | PC first, then N9 | M | S-SCENE (legacy) | OWED | |
| R47 | #1876 / H-1875 | legacy sidebar switch does not bump `ReloadGUIPointer` twice (one pass per row) | N9 | M | S-SCENE (legacy) | OWED | R45 |
| R48 | #1743 H-1743, PR #1931 | "cold chat open and warm chat open (lease only)" | N9 | M or N; compare with base beyond noise; markdown/katex first-use chunk load | S-SCENE | OWED | R26, R52 |
| R49 | #1743 PR #1931 | "After `pnpm build`: `dist/index.html` modulepreloads without katex or markdown-it chunks (R4)" | PC | production build, inspect `dist/index.html` | - | NOT-DEVICE (host check, not done) | |
| R50 | #1808 H-1808 (1) | "a chat with a Lua trigger script still runs its scripts (display/edit and send triggers)" | N9 | char with Lua triggers; mock | S-HEAVY | OWED | R40-R43 |
| R51 | #1808 (2) | "the first send after a cold start runs Lua correctly (the first Lua use pays the chunk load)" | N9 | cold start, mock | S-HEAVY | OWED | R52 |
| R52 | #1809 H-1809 | "cold start then open a chat (ChatShell first load) and first send with streaming (one reply, message once, no alert)" | N9 | M/N; mock streaming | S-SCENE | OWED | R38, R51 |
| R53 | #1809 | "abort mid-stream on that first reply" | N9 | mock `--chunk-delay-ms` | S-SCENE | OWED | |
| R54 | #1809 | "first regenerate after cold start" | N9 | cold start | S-SCENE | OWED | |
| R55 | #1809 | "Lua `simpleLLM` trigger before any send" | N9 | synthetic card with `simpleLLM`; cold start | S-HEAVY | OWED | |
| R56 | #1809 | "LLM translation before any send" | N9 | translation model on mock; cold start | S-SCENE | OWED | |
| R57 | #1809 | "a colour-mode theme pack cold chat open compared with base (CSS order)" | N9 | theme pack fixture; base APK or recorded base values | S-SCENE | OWED | |
| R58 | #1786 D1 | "Note 9 .rtb export with a synthetic unit over 16 MiB. Run it first with `risu-measure-rtb-block=main`, then with the worker. Record the longest main-thread task, renderer peak memory and the MEASURE note. Restore and confirm classify ok and data equal. Peak memory is the evidence MC-11214 asks for" | N9 | M; fixture with a unit over 16 MiB (generator not located: TODO(evidence)); Save tap | S-RTB or own | OWED | R03 export tap |
| R59 | #1786 D2 | side-data section spill over 16 MiB, exported and restored | N9 | M; fixture | own | OWED | R58 |
| R60 | #1786 D3 | bulk chats export over 16 MiB; open the zip | N9 | M; fixture; Save tap | own | OWED | |
| R61 | #1786 D4 | page goes hidden during a stream entry | N9 | M; HOME key during export | own | OWED | |
| R62 | #1786 D5 | settings-only export with a section over 16 MiB, then restored | N9 | M | own | OWED | |
| R63 | #1795 D1 | PC Chrome LAN ship check: production build with MEASURE over `http://<LAN-IP>` with a `randomUUID` shim until #1798 (now merged, so shim unneeded), asset >= 64 KiB on the Node store key equals node:crypto SHA-256, note `sha256 worker=N main=M` | PC | prod build, LAN origin | - | OWED (PC) | |
| R64 | #1726 DV-f3 / DV-f3z | "INCOMPLETE (diagnostic only): no frame was in flight at screen-off or at the CDP freeze; data exact" (rerun, with a frame genuinely in flight) | N9 | RS (bench handle) | S-RS | OWED (explicit rerun) | |
| R65 | #1726 DV-f4c | "INCOMPLETE: harness read-back error ('list is not iterable'), no data wrong; an answered commit surviving a kill" | N9 | RS; fix harness `%TEMP%\risu-1726\dev-run2` | S-RS | OWED (explicit rerun) | |
| R66 | #1726 DV-f1 pr commits | "Commits NOT OBSERVED (invoke is not wrappable on a release page)" | N9 | - | - | DONE-on-record as limitation (data exact) | |
| R67 | #1709 DV-s5h (UI-save half) | "'UI bulk save requested by the hide' half is NOT RUN (the runner cannot produce one)"; CDP-issued hidden batch half PASS | N9 | RS; a real hide with a pending UI save | S-RS | OWED (hard) | |
| R68 | #1868 H-1868 (1) | "post a toast, dismiss it, wait over 10 s, confirm the status region is empty and a new toast still announces" | N9 | N/M; CDP read of `toast-live-polite` | S-SCENE | OWED | |
| R69 | #1868 (2) | "character with emotion images but no neutral one: no empty framed box; with a neutral image the frame and handle show" | N9 | `EmoNoNeutral.json`/`EmoWithNeutral.json` (scratch in `%TEMP%\risu-1842`, regenerable) | S-SCENE | OWED | F-B24 B2-5 (the old row, DONE-on-record PASS with the empty box observation D6) |
| R70 | #1899 H-1899 | "desktop and Android native HTTP against a server that sends a non-ASCII response header" | PC + N9 | scratch server sending Latin-1 header bytes (mock-openai cannot); N9 native fetch path (not CDP plain-fetch) | S-SCENE | OWED (PC part can precede) | |
| R71 | #1269 closeout N1 (comment 2026-12-12) | "Note 9 N1: the folder feature is hidden on Android; no folder section and no `folder_*` tool in a captured request" | N9 | build at or after `d5d523069`; Utility workspace editor; capture request | S-UTIL | OWED | |

### C. Rows still on #349 (body, F-TRI) not covered above

| Row | Source | Text | Plat | Status |
|---|---|---|---|---|
| R72 | #349 T01 (#184) | Studio soft-keyboard close focus | N9 | DONE-on-record (PARTIAL; MC-1505 sequence not reachable by taps; MC-1520 accepted, F-B24 B2-1) |
| R73 | T02/T03/T04/T07 | "This chat" sheet; DV2; X1 phone leg | N9 | DONE-on-record PASS (F-B24 B2-2, B2-4, B2-5); T03 W5 = R13 |
| R74 | T02 S6, T03 W6, T06 M5, T08, T09, T10, T12 TalkBack | TalkBack set | N9 | POST per F-TRI "post-0.1.1 list" (needs tbdriver); T09/T10 parked MC-2131 |
| R75 | T16, T22, T24 (true multi-share), T26 paste, T29 S13-1/S13-3, T30 D5, T31 D10/D11 | - | N9 | POST per F-TRI (maintainer approved list 2026-12-11 per #1842 body) |
| R76 | T35/T36 (#289/#296) | native reply rows | N9 | = R17-R24 |
| R77 | T17, T21, T23 | = R25-R27 | | |
| R78 | T32 DV-S8-1, DV-S9-3 | PC Tauri rows | PC | owned by #1833 (open) |
| R79 | T15 upgrade half | MC-350 install-over check | N9 | blocked on a maintainer-signed candidate APK (F-TRI) |

### D. #349 comment rows of 2026-11-22 / 11-27 (UNCERTAIN: grep of `Agents/Findings-2026-11-28*`, `12-04-phone-batch-b`, `12-08-owed-rows`; not traced to raw)

| Row | Text | Status |
|---|---|---|
| R80 | #246 D6 (studio/undo cue), D8 (TTS + reply done), toast cue (kind cue; Undo offer silent MC-3566), D5 legacy send with `FORCE_LEGACY_BRIDGES` + TalkBack | No answering finding found; "#246 D7 skipped as the brief says" (`Findings-2026-12-04-phone-batch-b.md` section 5). OWED/UNCERTAIN. Needs D build for D5, CDP probe on `AudioBufferSourceNode.prototype.start` |
| R81 | #246 D7 airplane mode UI cues | "Lane B's guard blocked airplane mode"; Wi-Fi is already off by rule, so the row may be reinterpretable by maintainer. OWED/UNCERTAIN |
| R82 | #450 image-budget rows (12 x 7 MiB personas etc.) | "The rerun is paused"; skipped in 12-04 batch b; no later run found. OWED/UNCERTAIN |
| R83 | #452 N452-1 TalkBack ("Back" announced; Search spoken) | no run found; needs TalkBack: POST-like. OWED/UNCERTAIN |
| R84 | #688 ChroMemory S3 rows, #768 | "Skipped: #768, #688" (11-28); no answer found by grep. UNCERTAIN |
| R85 | #301 (partial), #816 N1/N2/N7 (PARTIAL), #686/#613 (PARTIAL) in `Findings-2026-11-28-device-rows-note9.md`; #301 later has `Findings-2026-12-07-301-note9.md` | not traced further. UNCERTAIN |
| - | #301/#479/#591/#221/#721/#751/#834/#681/#616-#811/#598 | DONE-on-record (`Findings-2026-11-28-device-rows-note9.md` ran them; #751 D-3/D-4/D-8 `Findings-2026-12-03-phone-8-rows.md`; #591 reproduced bug `...11-30-device-run-dq-r1.md`) |

## SUGGESTED ROUNDS (design opinion, labelled; minimises installs and state resets)

App-state groups: S-FRESH (pm clear, first-run Welcome); S-RTB (F2.rtb 500-char library restored, Wi-Fi off, no connections); S-SCENE (`c664-scene.bin`, six characters N30..N10000, mock on own reversed port, `make-chat-scene-fixture.mjs --messages-n10k --plain-fetch off`); S-HEAVY (`risu1715.bin` HEAVY1462 + `runaway1718.bin` + synthetic Lua cards); S-UTIL (5000-conversation `.rtb` + a workspace/task preset + mock tool-call); S-A20K (`assets20k.bin`, B3); S-DBG (debug-signed data); S-RS (RS build, bench handle).

0. Host/PC, no phone: R49 (build + inspect `dist/index.html`), R63, PC half of R70, PC half of R45/R46, decisions R14/R15/R13 (accept/POST), MOCK tooling (add `usage` reply field for R29, `--drop-after-bytes` for R22, a Latin-1 header server for R70), generate fixtures (>16 MiB unit for R58-R62).
1. Build M (plain `-Measure`, current main, test-signed). One install, then states in this order:
   - S-FRESH first: R36, R37 (R37 needs withheld chunk).
   - S-RTB: R02 (+R11 S-A), R03 (maintainer taps Save), R06/R08 (#1740, 500 chars, same as baseline), R58-R62 (export rows share the Save tap and fixtures; they need own library state, so after R06), R07 if landscape is arranged, R11 S-D (485-char `.bin` import last, replaces the library).
   - S-SCENE (normal-behaviour rows can ride build M): R44, R45-R47 (legacy-mode toggles), R48/R52-R54/R56/R57 (cold starts, one per row), R38, R39, R16, R21, R68, R69, R70 N9 half, R13 optional.
   - S-HEAVY: R10, R40-R43, R50, R51, R55, R26, R27 (R27 after R16/B2 residuals).
   - S-UTIL: R31-R35, R32, R29 (after the mock gets usage), R71.
2. Build RS (+MeasureFeature): R64, R65, R67 (one install, S-RS; reuse the 44.7 MB synthetic backup and `%TEMP%\risu-1726\dev-run2`).
3. Build D (debug, one MC-3874 uninstall): R01, R09, R28 (pre-S5 debug APK first, then S6+ debug over it), R80 D5. Do this last (or first), because switching signature wipes the profile and the Keystore-keyed connections.
4. Long/separate lease: R25 (two windows 25 h apart, M build, S-A20K) with R27 on the same fixture if time allows; thermal dual gate.
5. Maintainer hand: R03 Save tap, R18 "Save as .txt", R15 D3/D7 finger, R07 rotation if the emulated width fails, TalkBack set (R74), R05 (needs a LAN origin decision).

## PREREQUISITES AND RISKS

- Phone 2 currently holds the B1 DEBUG APK (F-B1 "still installed on phone 2"; its profile: F2 restore, connection `mockd4`, preset `d4`, workspace "Workspace" script `rtn`). Installing M over it needs the MC-3874 uninstall; Keystore-keyed connections then show "This device cannot read the saved key" (seen in B1). Phone 1 state: end helper `pm clear`s.
- Fixtures live in scratch `%TEMP%` folders from earlier sessions (`risu-devbatch3`, `risu-1842`, `risu-devbatch`, `risu-devbatch2`, `risu-b715`, `risu-1726`); not verified to survive. F2.rtb (250,907,524 B) needs an app export or PC build; its "older backup" confirm appears on every F2 restore.
- Save dialogs need the maintainer (MC-10451); B1 lost five attempts at T33 to dialog timing and a midnight date rollover in the default `.rtb` name. Read the dialog name before any exact-name `rm`/`pull`.
- Mock-openai gaps: no usage field (R29), no `--drop-after-bytes` (R22), cannot send a non-ASCII header (R70). The mock streams one piece per word (about 14 words), so hidden-leg timing must be set with `--chunk-delay-ms`.
- Chunk-withheld rows (R35, R37): the app serves assets from the bundle; neither handoff names a mechanism ("needs a build with the chunk withheld"). CDP request blocking might not reach the Android asset protocol: UNCERTAIN, test before relying on it; otherwise a scratch build with the chunk removed (a scratch worktree, never the repo).
- All taps are CDP touch (page pointer logic, not OS delivery, MC-1669); `user_rotation` does not stick, `adb input draganddrop` produces no Sortable drag (12-08). Real-finger rows stay maintainer rows.
- Baselines are cross-phone/cross-build: #1740 and B1 on phone 2 (`2ac80128013f7ece`), #1838 on phone 1 (`29f3cde9193f7ece`). Use the same phone for before/after and keep thermal gates (battery <= 34 C; CPU zone unreadable without root).
- `performance.memory.usedJSHeapSize` is constant 21.7 MB on these phones: peak heap (R58 asks renderer peak memory) must come from PSS sampling, not that field.
- R05 cannot run with Wi-Fi off and the guard's CDP forward forms; it is the one row that stays blocked until the maintainer permits a LAN origin or a guard form.
- Not rows (defects/leftovers from F-B24): F-B24 D1 (#1839 persona label lag), D3 (fixed #1868), D6 (fixed #1868).
- Build identity: must be built from a commit at or after `6fbd439b9` (or at least `730d9b5bf` for #1740, `7da0c0d64` for #1875/#1876, `621fbe273` for #1809); record the signed SHA-256 and `apk-readback`.

## UNCERTAIN / not verified

- Section D rows (R80-R85): only grep-level evidence.
- Whether `-MeasureFeature` alters cold-start timing (decides if RS can replace M for R06): not checked.
- Where store2 files live under `run-as` for R28: not read.
- Row text of "#1718 D-2 retest" and the unit generator for >16 MiB: TODO(evidence).
- #349 body currently unchanged since the triage (last update is the 2026-12-12 comment); F-TRI's tick/strike proposals were not applied.

Scratch artifacts: none created besides this file.
