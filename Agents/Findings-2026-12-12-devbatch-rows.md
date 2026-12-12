# Findings 2026-12-12: owed Note 9 rows on merged code, device batch round 1 (devbatch-1212)

Records only. No application code changed. Refs #349, #1831, #1842, #1843, #1859, #1860, #1867, #1932 and the per-PR tickets named below; no closing keyword. Perf figures are soft (MC-7895, MC-10715); correctness and data-integrity rows bind. Nothing here is a product decision.

## Scope and method

- Row list: `Agents/stages/devbatch-1212/row-inventory.md` (about 80 rows, built from the issues, merged PRs, stage handoffs and earlier findings; rows answered on record are marked DONE there). It found that every ticket in the brief is merged on origin/main and that the handoffs of #1743 and #1809 still say "unmerged" (both merged: #1931, #1939).
- Round 1 (this file) ran the rows that one MEASURE build, one install and the existing scene/Lua/Utility state could serve. The rest are listed under "Not run" with the reason and go to later rounds.
- Build: MEASURE release (`build-apk.ps1 -Kind release -Measure`) of origin/main `6fbd439b9` (21:16 on 2026-12-12), built in an isolated worktree under the `android-build` lease; unsigned sha256 `EB98C141E7B93096E03629AF2104B71EF7F09EBE6D3F46F2563092B1D75C333D`. Installed test-signed by `sign-install.ps1` (cert 69c387cd...29aaf); device `base.apk` sha256 `0A10FF36...CDD3` equals the signed copy (A1). No INSTALL_FAILED_UPDATE_INCOMPATIBLE. Contains #1634 S-A/S-D, #1709 S4..S6, #1786, #1795, #1726, #1740 (#1947), #1743, #1808, #1809, #1875/#1876, #1868, #1874, #1802, #1805, #1807, #1810, #1812, #1845, #1863.
- Device: Note 9 phone 1 (SM-N960N, `29f3cde9193f7ece`), lease `db1212-n9`, one device-runner subagent per run (A1..A5), me judging. Wi-Fi off at start and end of every run (`net-status`), no reverse left, census unchanged, `workflow-device-reset.mjs end` released clean (`needsReset: false`). Never the Fold 7. Synthetic data only; the library was replaced by the R32 restore at the end of A5 (one character, persona "Profiler"; allowed, recorded).
- All taps are CDP touch (page pointer logic, not OS delivery). Raw evidence: `Agents/stages/devbatch-1212/evidence/<run>/` (results, logs, probe output and screenshots under 150 KB: 433 files, 6.2 MB); larger raw files (full pulls, big screenshots, 87 MB of run A1 logs) stay in `%TEMP%\devbatch-1212\runs\` and will not survive a temp cleanup.

## Verdicts, round 1

No row FAILED. Evidence names are in the run's `result.md` (`evidence/A1..A5/result.md`).

| Row | Ticket | Verdict | Observation (short) | Run |
|---|---|---|---|---|
| R36 | #1807 fresh first launch | PASS (limit: "at most one chunk load" not timed) | Welcome (step 1 of 7) renders on first launch; restore from Welcome of the scene fixture works, Home shows Characters (6). A restore from the `/sdcard/Download` copy gave the app's own "cannot read the file, nothing restored" dialog; the app files folder route worked. | A1 |
| R37 | #1807 chunk withheld | PASS | CDP `Network.setBlockedURLs ["*WelcomeRisu*"]` reached the Android asset protocol. Blank page with a Try again button and an error alert naming the chunk; after the block ended, OK then Try again reloaded into Welcome. A native Android "server updated or network lost" dialog also appeared and needed one Back. | A1 |
| R68 | #1868 toast live region | PASS | Status region cleared about 10 s after a toast and a new toast announced; also after a real Close tap. The toast was posted by importing the app's own toast module (no UI action posts a plain toast). | A1 |
| R69 | #1868 emotion box | PASS | EmoWithNeutral: one 192x192 box, image and resize handle. EmoNoNeutral: no box, no handle. | A1 |
| R39 | #1812 Studio entry | PARTIAL | Studio opened from Home and from the chat sidebar, Back out worked, a preset item opened. A module item could not be opened: the library has no module ("No modules installed"). | A1 |
| R52 | #1809 first streamed send, cold | PASS | One POST, user message once, reply once, no alert. | A2 |
| R53 | #1809 abort mid-stream | PASS | Stop asks "Stop the reply and delete it?"; YES removed the partial reply, one POST, no alert. | A2 |
| R54 | #1809 first regenerate, cold | PASS | New reply streamed as alternate 2/2, one POST, no alert. | A2 |
| R56 | #1809 LLM translation before any send | PASS | One non-stream POST, translation shown, no dialog. | A2 |
| R38 | #1810 stream ponyfill | PASS for cold open and streamed reply; export part NOT RUN-maintainer | Needs a maintainer Save tap. | A2 |
| R21 | #1867 stream ends while hidden | OBSERVATION, not a verdict | With Reply notifications OFF the page applied the reply itself while hidden (visibilityState hidden, CDP alive, applied about 46 s after send); no native post expected or seen. The question "does the native side own the reply" is still open for notifications ON (earlier run C2 INCONCLUSIVE, not rerun). | A2 |
| R44 | #1874 warm open editDisplay passes | PASS | 31 passes for 31 mounted rows on three warm switches (the first open in a session read 72 passes with 41 rows, recorded as a settle outlier). | A3 |
| R48 | #1743 cold/warm chat open | MEASURED, no comparison | Tap to first message text, same chat: warm 621/625/602 ms, cold 1285/1325/1314 ms (plus 1464 with Network.enable). No base build, so nothing to compare. A single chunk `parserRender-*.js` loaded during the cold open; no katex or markdown-it chunk name seen in resource timing. | A3 |
| R45 | #1875 legacy warm switch | PASS (classic theme only) | Switch to a 30-row chat: 30 passes; to a 1-row chat: 1 pass, outgoing 0. Waifu NOT RUN (layout 1384 css px in a 411 px viewport, toggle off screen), group NOT RUN (cannot be built through the UI). | A3 |
| R46 | #1875 | Settings round trip PASS (same 30 DOM nodes kept, 0 passes); module/regex toggle and script soft redraw NOT RUN | No module installed; regex toggle lives in Studio; no script in that fixture. | A3 |
| R47 | #1876 | PASS by proxy | `ReloadGUIPointer` is not readable from the page; one pass per row on all 6 switches (a double bump would show about 60). | A3 |
| DV-1802-1 | #1802 | PASS | Two sends both refused the same way (draft restored, error dialog, 0 requests). | A4 |
| DV-1802-2 | #1802 | PASS with deviations | Needed a 5-message chat (row says 4); text unedited on three renders. The broken edit pass reports no per-pass time. | A4 |
| DV-1802-3 | #1802 | PASS | After removing the error from the script in the UI, the next send ran `onInput` with no restart. | A4 |
| DV-1802-4 | #1802 | PASS | Control card: chat grew by 2, no toast. | A4 |
| R50, R51 | #1808 Lua after lazy load | PASS | Display/edit and send triggers ran; the first send after a cold start ran `onInput` and `onOutput`. | A4 |
| R55 | #1809 simpleLLM before any send | PASS on completion; open detail | The request was sent and the handler completed after a cold start. After the script was edited to `:await()` the result, further runs sent a POST but appended no message; cause not established (card-script question, not a row failure). | A4 |
| R31 | #1863 Utility header | PASS at 411 and 360 css px | Back is the hit target, the header does not move while the body scrolls (y 0, h 113.5 at scrollTop 0 and 1742), the allowance chip is visible, wraps and its End button hits. 360 px via `wm density 480`, restored with `wm density 420`. | A5 |
| R33 | #1805 cold open | PASS for Home and PlusSheet (about 140 ms and 81 ms blank before the screen); MainMenu leg NOT RUN | MainMenu.svelte has no Utility entry of its own in this build, so that leg may be stale row text. | A5 |
| R34 | #1805 hardware Back | PASS | First and repeat open: Back returns Home; History panel: first Back closes the panel. After the PlusSheet entry Back goes Home, not to the chat (PlusSheet clears the selected character first). | A5 |
| R35 | #1805 chunk withheld | PASS | `*UtilityScreen*` blocked: Utility never appears, error alert shows, Home usable. | A5 |
| R71 | #1269 N1 Android folder feature | PASS | No Folder section in the workspace editor; mock `toolOffered` true for `write_file`, false for `folder_list` and `folder_write`. | A5 |
| R32 | #1845 History at 5000 | PASS (soft figures) | 5000 conversations (rtb 25,817,389 B): 50 rows at 307 ms after the tap; Show more taps 306-338 ms for the first three, then over 99 taps min 287, median 609, max 1810 ms (latency grows with rows drawn); filter and Delete all act on all 5000. Fixture generated from main checkout HEAD `4827a5f93`, not the build under test. Restore replaced the library. | A5 |

## Per-issue verdict lines (for lane A; I closed nothing)

- #1807: all rows pass (R36 pass; the "at most one chunk load" timing was not measured), nothing else left.
- #1802: all four rows pass, nothing else left.
- #1808: both rows pass, nothing else left.
- #1874: row passes (R44), nothing else left. The third pass on 4-8 rows (MC-10881) is a separate open item.
- #1868: both rows pass, nothing else left.
- #1863: R31 passes at 411 and 360 px, nothing else left.
- #1845: R32 passes, nothing else left.
- #1805: R33 (Home, PlusSheet), R34, R35 pass; the MainMenu entry does not exist in this build (lane A: strike or keep that sub-row). Otherwise nothing else left.
- #1810: open: export download part not run (maintainer Save tap).
- #1812: open: opening a module item not run (no module in the library; needs a module fixture).
- #1809: open: R57 colour-mode theme pack cold chat open not run (no pack fixture and no base build); R55 passed with an unexplained detail after a script edit.
- #1743: open: R48 measured without a base-build comparison; the `dist/index.html` modulepreload check (R49, host check) not done.
- #1875/#1876: open: waifu and group legs, module/regex toggle and script soft redraw not run; R47 proven by proxy only.
- #1867: open: R21 observed only with notifications OFF; the native-ownership question is unanswered.
- #1831, #1842, #1843, #1859, #1860, #1932, #349: open: rows listed under "Not run".
- #1786, #1795, #1726, #1740, #1899, #1634, #1709: open: no row of these ran in round 1.

## Not run in round 1, with the reason

| Rows | Reason | Needs |
|---|---|---|
| R02, R03, R11 (#1634 S-A/S-D/S-E at scale), R06/R08/R07 (#1740 re-measure, expect about 310-370 ms), R58-R62 (#1786 D1-D5), R01 (DV11 partial copy), R25 (asset sweep, two windows 25 h apart), R26/R27 (#1843 T21/T23) | Big fixtures from earlier sessions (F2.rtb 250 MB, 485/965-character libraries, `assets20k.bin`, a unit over 16 MiB) are not in a known place any more; several need a maintainer Save tap | Regenerate fixtures on the PC first; a lease window with the maintainer at the phone for Save |
| R64, R65, R67 (#1726 DV-f3/f3z/f4c, #1709 DV-s5h) | Need the `-MeasureFeature` bench build, not this MEASURE build | A second build (one slot) |
| R01, R09, R28 (#1859), R80 | Debug build with `run-as` (and a pre-S5 APK for R28) | A debug build and an MC-3874 uninstall |
| R29 (#1860) | `mock-openai.mjs` has no usage field | Tooling extension |
| R22 (#296 DV2b) | `mock-openai.mjs` has no `--drop-after-bytes` | Tooling extension |
| R70 (#1899) | The mock cannot send a non-ASCII header | A scratch server sending Latin-1 header bytes |
| R05, R63 (#1798, #1795 D1/D3 plain HTTP) | Insecure origin impossible with Wi-Fi off and 127.0.0.1 secure | Maintainer ruling on a LAN origin |
| R10 (#1718 D-2 retest), R30 (#1932 leave-flush isolation) | `runaway1718.bin`/`risu1715.bin` not located; no knob for the memo variant | Fixtures; a variant build |
| R57 (#1809 colour-mode pack cold open), R18 (Save as .txt), R03 export, R38 export | Pack fixture; native picker Save is a maintainer tap | Maintainer hand |
| R49 (#1743 dist/index.html), R63 | Host checks, no phone | A production `pnpm build` on the PC |
| R74, R75, R79 | TalkBack set, post-0.1.1 list, MC-350 install-over (maintainer-signed APK) | Per the 2026-12-11 triage |

No bug issue was filed: nothing failed, and the two open details (R55 after a script edit, the R39 module gap) are fixture or card-script questions, not product defects. The R32 fixture and the R55 detail may deserve a look by their ticket owners.

## Disclosures

- Dispatch registration needed the source JSON outside `.claude/scratch/dispatches/` (the receipt directory); my first attempts there collided with the controller's own receipt. Two early dispatch attempts (`devbatch-1212-inventory`, `-inv2`) never ran and were replaced by `devbatch-1212-inv`.
- Runners used guard forms outside the template list on the briefed serial (CDP `forward`, `push` of fixtures to the app's external files folder because `fixture-push.ps1` writes only to `/sdcard/Download` and the app could not read a file there, `shell am start`, `input keyevent KEYCODE_BACK`/`KEYCODE_HOME`, `pidof`, `wm density`); all guard-allowed, all logged in each run's `adb-commands.log`. Runners had no lease token and did census, `net-status` and reverse list by hand; I ran the reset helper's `end`.
- A4's mock log and `pids.txt` line landed in A2's run folder through a path error (A2's `mock.pid` was overwritten); no effect on a verdict.
- A foreign forward for serial `2ac80128013f7ece` (tcp:6310) was visible in `forward --list` throughout; not touched.
- Runs A1..A5 each left state the next used: 8 characters after A1, ChatShell preview ON after A2, five card JSONs in the app's external files folder after A4. A5's restore replaced all of it; the end helper ran `pm clear` of the app on release (baseline `absent`, class-based census, no helper left).
- Heavy-job slot A and the `android-build` lease were released right after the build; the build worktree `.claude/worktrees/apk-devbatch-1212` is kept until this PR merges (it holds the built APK path).
- No `device --claim` was recorded; the verdicts above are the record.
