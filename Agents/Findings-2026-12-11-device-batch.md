# Findings 2026-12-11: device batch for merged tickets #1672, #1677, #1678, #1703, #1673, #1634 (S-B), #1733, #1720

Docs only. Names the tickets above; no closing keyword (they are closed or, for #1634, stay open for its later stages). No application code changed. Raw files stay in `%TEMP%\risu-devbatch\` (not committed): per phone `p1\`, `p2\` (result files `result-*.md`, `adb-commands.log`, screenshots, rings, long-task lists, memory samples), `fixtures\NOTES.md`, the build logs, `brief-*.md`. Runners (`device-runner`, `device-tester`, one dispatch per phase) recorded observations; every verdict below is the orchestrator's. Perf bars are soft (MC-7895). Labels: MEASURED = read from the raw files of this run; INFERENCE = reasoned, not measured.

## Conditions

- Code: origin/main `7e0535e23` (contains #1733, #1734, #1724, #1719). Two APKs from one detached worktree: a MEASURE release (`VITE_RISU_MEASURE=1`, unsigned sha256 `F6D7160B...5E32`, re-signed with the persistent TEST key, signed sha256 `2DB57103...65B3`) and a debug APK (sha256 `B0F8B714...4568`, debug-signed). `git diff --ignore-cr-at-eol --stat` of the build worktree was empty (only eol churn on `AndroidManifest.xml` and `gradlew`). Decision MC-10453 in `Agents/mc/device-batch.md`.
- Phones: Note 9 phone 1 (`29f3cde9193f7ece`) and phone 2 (`2ac80128013f7ece`), both SM-N960N, WebView Chrome 156. Wi-Fi off at every start and end (`net-status` `wifi_enabled=off associated=no`). Leases `devbatch-p1` and `devbatch-p2`; `workflow-device-reset.mjs end` ran on both and released clean (end census equals the baseline). The build slot (`devbatch-build`) was released after both APKs were hashed.
- Synthetic data only. Fixtures (scratch, `fixtures\NOTES.md`): `batch-20x10mb.bin` (20 characters of 10 MB, 210,027,114 bytes), `thumb-20mb.png`, `assets-200.zip` (200 PNGs, 3 folders), `plugin-50x20.bin` (50 characters and 20 modules with AssetGod folders and CMv5 memos/thumbnails), and the earlier `home-1000-shelf.bin` (965 characters, sha256 `95DB6033...1923`). The 485-character `m2-mix18k.bin` was not used: the 965-character library has a like-for-like baseline in `Findings-2026-12-11-1734-cold-start-965.md` and its 45 MB file reaches the phone through the CDP chooser.
- File picks: maintainer rulings MC-10450 and MC-10452 (CDP file chooser, synthetic files, this batch only). Save dialogs: MC-10451 (maintainer taps Save). `pick.mjs` (scratch) answers the chooser with an in-page `File` built in 6 MiB chunks, so the 210 MB fixture also went through it.
- `performance.memory.usedJSHeapSize` read **21,700,000 in every sample of every run** (1244 samples in T5-D3 alone): the value is coarse and carries no signal here. Peak JS heap is therefore NOT measured anywhere in this batch; PSS from `dumpsys meminfo` is the memory evidence (MEASURED).

## Results

| Row | Ticket | Phone | Build | Result | Evidence |
|---|---|---|---|---|---|
| T4-D1 bulk export of 20 characters (200 MB) | #1672 | 2 | MEASURE | PASS | `p2\result-p2d2.md` |
| T6c import of a 200-file ZIP | #1677 | 2 | MEASURE | PASS | `p2\result-p2b.md` |
| T6d Cut, Paste, Finish | #1678 | 2 | MEASURE | PASS | `p2\result-p2b.md` |
| T2-UI-D1 library thumbnail from a 20 MB image | #1703 | 2 | MEASURE | PASS | `p2\result-p2a.md` |
| T2-UI-D2 memo flush on leaving | #1703 | 2 | MEASURE | INCONCLUSIVE for the leave-flush path (the text was kept in every variant; the idle commit is not excluded) | `p2\result-p2a.md`, `result-p2b.md` |
| T5-D3 plugin import over 50 archived characters and 20 module stubs | #1673 | 2 | MEASURE | INCONCLUSIVE (heap not measurable, archived state not observable; time and counts recorded) | `p2\result-p2c.md` |
| A10 in-app .bin export, worker under the app CSP, PSS | #1634 S-B | 1 | MEASURE | PASS | `p1\result-p1b.md` |
| A6 re-profile of the 29-40 s window | #1733 | 1 | MEASURE | PASS (soft bar) | `p1\result-p1a2.md`, `msr-1..8.json` |
| D1 renderer kill | #1720 | 1 | debug | PASS | `p1\result-p1c.md` |
| D2 mid-call kill, last mark is a start | #1720 | 1 | debug | PASS at bridge level (real script tool not driven) | same |
| D3 short-call marks | #1720 | 1 | debug | PASS at bridge level | same |
| D4 legacy bridges | #1720 | 1 | debug | INCONCLUSIVE (bridge present; legacy selection not verified) | same |
| D5n guarded start of the unexported screen | #1720 | 1 | debug | PASS | same |
| D5 launcher step, D6 emulator `Pixel_6a_LowRam_35` | #1720 | - | - | MAINTAINER-OWED, not attempted | `Agents/stages/1720/STAGE_HANDOFF.md` |

Totals: 10 PASS, 3 INCONCLUSIVE, 0 FAIL, 1 maintainer-owed row naming two items (D5, D6). Device claims (`device --claim`) were recorded under the live phone 2 lease for the six phone 2 rows (`DV-1703-T2UI-D1`, `DV-1703-T2UI-D2`, recorded as `pass` before the doc check and superseded by the INCONCLUSIVE verdict here, `DV-1677-T6c`, `DV-1678-T6d`, `DV-1672-T4-D1`, `DV-1673-T5-D3`). The phone 1 rows were NOT claimed: phone 1 was released after its last run, taken by another session before this session recorded claims, and a claim needs a live lease. Their evidence is the result files above.

### #1672 T4-D1: bulk Export of 20 characters

Library of 21 characters ("Synth Bulk 01".."20" at about 10 MB each, one small character). 20 selected in Grid edit mode, bulk menu Export, default format "CharX with assets", then the Android Downloads save dialog (`characters_export.zip`), which the maintainer answered by tapping Save (the first attempt waited 12 minutes with nobody at the phone and is NOT RUN, recorded in `p2\result-p2d.md`; MC-10451). MEASURED after the tap: streaming took about 53 s to the final notice "Exported 20 characters." with no skip or restricted line; same pid before and after (no crash, no reload); TOTAL PSS about 153 MB while the dialog waited, 313 MB right after Save, peak **407.5 MB**, 224 MB settled; longest main-thread task 443 ms over the whole 212-task session (taps included). The size of the written file was not checked (no folder listing, MC-1666 rules); the notice and the unchanged process are the evidence. Hardware: Note 9.

### #1677 T6c: ZIP import of 200 files

"Import ZIP" tapped, the chooser answered over CDP with the synthetic ZIP (1,091,399 bytes). MEASURED: "Added 200 files from the ZIP" about 14.8 s after the file was handed over (upper bound, 250 ms polling), no clash question, tab "Assets 30" to "Assets 230", folders portraits 60, scenes 60, props 40, "No folder" 70, unchanged after a cold restart. TOTAL PSS 231,819 KB before and 226,400 KB after. Studio was reached through the device-local "Studio (preview)" switch (Settings > Accessibility), which the runner turned on through the app's own UI; it is a preview setting, not a defect.

### #1678 T6d: Cut, Paste, Finish

Five rows cut from "Synth Studio Char", pasted into the module "Synth Mod A" ("Pasted 5 assets", no clash prompt), then "Finish move" on the character's list ("Moved 5 assets", `Saving...` then `Saved`). After a cold restart: the character list holds 225 distinct names (studio-asset-06..30 present, 01..05 absent), the module lists 9 rows (modA-asset1..4 and studio-asset-01..05): the rows are in the module only. MEASURED. The Finish offer appears on the source character's list, not in the module list.

### #1703 T2-UI

- D1: "Set library thumbnail" from the long-press menu of one character with the 20 MB image (answered over CDP). The tile changed to a smooth grey while the 20 neighbours show colour noise (screenshot `p2\s20-grid-restart.png` opened). INFERENCE: grey is what a 3:4 downscale of random-noise RGB averages to, so the fixture cannot show a visible picture; the evidence that it took is the changed tile, a changed data URL (15,181 against about 19,300 characters), and that it survives a cold restart in Grid, List and Simple (DOM and one opened screenshot). The chat header shows no avatar at all; message avatars and the sidebar rail keep the character's noise avatar, not the thumbnail. The thumbnail kind in the DOM is `data:`, as before the set.
- D2: memo `memo-batch-d2` typed, HOME key, app swiped out of recents (one `input swipe`, recents screen only), relaunch: the text was kept. The gap from insert to HOME was 1.39 s and 1.04 s in the first run (the lease renewal sits in the helper), which does not isolate the leave-flush from the 1 s idle commit, so the rerun used the guard directly: 525 ms insert to HOME exit, then `am force-stop`, `am start`: `memo-batch-d2c` kept. The guard log shows the force-stop about 5.5 s after the HOME key, so the app was backgrounded long enough for the 1 s idle commit to fire; the leave-flush path is therefore NOT isolated by any variant (the 1.04 s variant also had its force-stop seconds later). MEASURED: the memo text survived swipe-away and force-stop in all three cases. Verdict INCONCLUSIVE for the flush-on-leave mechanism; a row that isolates it would force-stop within the idle window, in one guarded call right after HOME.

### #1673 T5-D3: plugin import over 50 archived characters and 20 module stubs

Fixture restored (Home "Characters (50)"), cold storage setting already on ("Archive characters and modules at startup"), two cold restarts with 60 s waits, nothing opened. The row "Import plugin data" is only in the new Settings layout ("New Settings screen (preview)", turned on through the app's UI). MEASURED: tap to final notice **181 s**; the first about 150 s showed "Looking for plugin data..." then "Still working", then "Importing plugin data: N of 70" for about 25 s. Final notice verbatim: "Imported 50 memos, 50 thumbnails and 280 folders. Modules: 20 unloaded, 0 stayed loaded. If the plugin is still on, it may overwrite these changes. Turn it off." No Skipped, Kept, not-reached or shared-ID line; no Undo control seen in the dialog. The stayed-loaded count is 0. NOT measured: peak JS heap (constant coarse value) and the archived state itself (the UI shows no stub marker; the "20 unloaded" line is the only consequence, INFERENCE that the modules were stubs). TOTAL PSS 190,360 KB before and 215,432 KB after (no samples during the run, so no PSS peak). Verdict INCONCLUSIVE for the row as written (it asks for the peak heap), with run time and stayed-loaded count recorded.

### #1634 S-B A10: in-app .bin export on the MEASURE build

Settings > Backup & Files > "Save Backup Locally" on the 965-character library, ring `__risuImportPhases` on (`risu-measure-import`), page long-task observer, PSS sampled every 5 s. Two exports, both ran to "Backup saved":

| | Export 1, default | Export 2, knob `risu-measure-export-gzip=main` |
|---|---|---|
| gzip note | `via=worker rawBytes=40617474 compressed=11241755 batches=43 waitMs=5375` | `via=main reason=disabled rawBytes=40617474 compressed=11241648 batches=0` |
| longest main-thread task in the export | 701 ms | 5,096 ms |
| PSS peak (5 s samples) | 261.8 MB | 270.3 MB (idle baseline 185 MB) |

MEASURED. The module worker loaded from the real bundle under the app CSP and ran with no fallback; the compressed size differs by 107 bytes between the two paths, and the plan's byte-compare claim is about the bytes of the same sink, not about the two runs' sizes (the 107 B difference is not explained here; the two exports ran minutes apart on live data, INFERENCE). The export wall time is not comparable between the two: Export 2's page was hidden from about 15:35:26 to 15:35:37 (INFERENCE: a system dialog, bounded only by two polls and no screenshot) so its wall time may include waiting. The runner did not see the save dialog of Export 1 (the export finished in about 27 s). The 701 ms task at `export writer opened` is the next main-thread cost after the gzip moved; INFERENCE only for its cause.

### #1733 A6: the 29-40 s window of a normal start

n=8 MEASURE cold starts of the 965-character library (`cold282.ps1`, unchanged scripts of #282 and #1734), every start `LaunchState: COLD` (TotalTime 196-218 ms), Home, nothing pressed. Same metric computed from the raw JSON of both runs (long tasks of at least 50 ms with a start between 29 s and 40 s of page time):

| | #1734 baseline (build `340202b1d`, n=8) | this batch (`7e0535e23`, n=8) |
|---|---|---|
| tasks in the window | 5-8 (median 7) | 4-7 (median 5) |
| total in the window | 510-773 ms | 334-617 ms |
| longest task in the window | 149-187 ms | 131-154 ms |
| the task at about 32.5 s (149-187 ms) and the one at about 32.9 s (53-69 ms) | present in all 8 starts | absent in all 8 starts |
| tasks over 50 ms to 45 s | 29-31 | 25-29 |

MEASURED. What remains in the window of the new build: a 60-85 ms task at about 30.0 s and one at about 32.1 s (the 2.1 s cadence tasks that the older build also had), a group of 1-3 tasks of 93-154 ms at about 34.2-34.5 s (one task in two starts, two in one, 2-3 in five), 0-3 tasks of 54-66 ms at 36-39 s, and a few 50-65 ms tasks at 32.3-33.2 s in starts 5, 6 and 7. The ticket's baseline of "4-5 tasks at 50-196 ms" was the 485-character library; the like-for-like 965-character baseline is above. Verdict: the large 150-190 ms task at about 32.5 s is gone and the window total fell by roughly a third, the count fell by about two; the ticket's bar (soft, MC-7895) is met, the count is not under 4-5 in every start. NOT captured: the step's total wall time (the probe's marks carry no maintenance-step mark; MEASURE marks around the startup maintenance step would be needed) and the two CPU profiles (starts 7 and 8 wrote none: `msr-7.cpuprofile`, `msr-8.cpuprofile` are missing, a script observation, no error was raised). One library, one phone, one build revision.

### #1720 X1: exit record, rows D1-D4, D5n (debug build)

Fresh profile (first-run screen), `run-as ... cat no_backup/exit-record/<ring>.cur` through the guard (allowed). The real MCP script tool was NOT driven: D2, D3 and D4 wrote their marks by calling `window.__risuTaniumExitMarks.mark(...)` over CDP exactly as `exitMarks.ts` does. MEASURED:

- D1: `Page.crash` with the app in front: the app relaunched itself with a new pid; `losses.cur` gained `p=1 pid=24952 crash=1 lowMem=0 action=0 loop=0 fg=1 dur=1 okb=1 av=... tot=... thr=... md=0` (fg=1, memory fields present). The numeric meaning of `action=0` was not decoded by the runner (RELAUNCH expected from the plan: INFERENCE from the enum order, not read).
- D3: in the relaunched process (`p=2`, larger than the loss row's `p=1`) a start (`k=0`) and an end (`k=1`) mark of call 1 were readable.
- D2: a start mark (call 2) and then `Page.crash`: the last mark of that process is `p=2 c=2 k=0` (a start), no kind-8 mark, and a loss row for the crashed pid was added.
- D4: started with `--ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true` (the guard allowed it), the bridge object exists and two marks were written (`p=3`). Nothing observed shows the legacy bridges were selected: INCONCLUSIVE.
- D5n: `am start -n .../.ExitRecordActivity` from the shell: "Permission Denial ... not exported" (exit 255).
- `exits.cur` held only its header throughout, as expected on API 29 (no exit-reason ingest); the plan's expectation of a `startProcess` line was not met by an observation of one (the handoff describes `startProcess` as the process ordinal, which `p` shows).
- Installing the debug APK over the test-key install failed with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`; MC-3874 applied (uninstall, install), synthetic data only.

## Maintainer-owed

- #1720 D5 (launcher long-press on a Note 9, "Crash record", header and Copy row clear of the system bars; the maintainer's tap, MC-10276/MC-10277) and D6 (emulator `Pixel_6a_LowRam_35`, the maintainer clicks the shortcut): not attempted here.
- #1720 D2/D3 through the real script tool: not run (needs a model-driven chat; see proposed tickets).

## Proposed tickets (not filed)

1. **Plugin import scan phase (#1673).** 150 of 181 s of the run showed only "Looking for plugin data..." with "Still working" and no count, before "N of 70" began. A progress count or a cheaper scan for the 70-owner case; the cause of the 150 s is not established here (INFERENCE: the archived-character restores or module stub loads of the dry run). Class: perf and progress, needs a CPU profile first.
2. **Measurement: heap source for device probes.** `performance.memory.usedJSHeapSize` is quantised and constant at 21.7 MB on these phones, so every heap row owed by a plan (#1673 T5-D3, the #1634 stage rows, the #1715 rows) cannot be answered by it. A MEASURE-build heap read over CDP (`HeapProfiler`/`Runtime.getHeapUsage`) or a PSS sampler running during the run belongs in the device tools. Tooling only.
3. **A6 follow-up (#282 family).** The remaining tasks of 93-154 ms at about 34.2-34.5 s were not attributed (no CPU profile was written); a profiled start and MEASURE marks around the startup maintenance step would give the step's wall time and name them.
4. **X1 device rows need a script-tool harness (#1720).** A mock-model chat that makes the real script tool run would turn D2 and D3 from bridge-level into tool-level, and a MEASURE/debug-visible indicator of which bridge mode the page got would make D4 decidable. Test tooling.

No defect was found by this batch that needs a code fix.

## Limits

One run per row on one phone (rows of one ticket on the same phone are not independent of each other's profile). PC numbers none. No NORMAL-build run (MEASURE only). T4-D1's output file was not inspected. The CDP-chooser route feeds an in-page `File`, so it does not prove the Android picker's content-URI path for the same pick. The `device --claim` bookkeeping covers phone 2 only (see Results).
