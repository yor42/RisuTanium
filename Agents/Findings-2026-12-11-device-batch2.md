# Findings 2026-12-11: device batch 2 for #1718 (D-1, D-2), #1767 (F4) and #1634 S-C

Docs only. Tickets: #1718 and #1767 are closed, #1634 stays open for its later stages; no closing keyword (**Refs #1718, #1767, #1634**). No application code changed. Raw files stay in `%TEMP%\risu-devbatch2\` (not committed): `p2\` (result files `result-devbatch1211-*.md`, `adb-commands.log`, `marks.jsonl`, `sends.jsonl`, `d2.jsonl`, `d2c.jsonl`, `f4-hooklog.json`, `f4-dialogs.log`, `sc-ring-*.json`, `sc-lt-*.json`, `mem-sc1.log`, screenshots), `fx\` (fixtures), `fixture-runaway\NOTES.md`, `build.log`, `brief-*.md`. Runners (`device-tester`, one dispatch per phase) recorded observations; every verdict is the orchestrator's. Perf bars are soft (MC-7895); containment bars bind. MEASURED = read from this run's raw files; INFERENCE = reasoned, not measured. Decisions: `Agents/mc/devbatch-1211.md` (MC-10600..10602).

## Conditions

- Code: origin/main `09c0e6e0f` (contains #1782, #1783, #1784, #1785, #1787). One MEASURE release APK (`VITE_RISU_MEASURE=1`) from a detached worktree, re-signed with the persistent TEST key (cert SHA-256 `69c387cd...a29aaf`); unsigned sha256 `79E180BB...FA11E`, signed sha256 `866F2B16...97A8`. `git diff --ignore-cr-at-eol --stat` of the build worktree was empty (eol churn on `AndroidManifest.xml` and `gradlew` only). Build slot `devbatch1211-build` released after hashing.
- Phone: Note 9 phone 2 (`2ac80128013f7ece`, SM-N960N), lease `devbatch1211-n9`, ports 6311-6313. Wi-Fi off (`net-status` `wifi_enabled=off associated=no`) at every start and end of every run; `reverse --list` empty at start and end. `workflow-device-reset.mjs end` released clean (baseline `equal`). Phone 1 was held by another session and not used.
- Synthetic data only. File picks over the CDP file chooser: MC-10600 (maintainer ruling, this batch only). Fixtures: `risu1715.bin` (the #1715 heavy fixture, sha256 `71283434...a8a076`), `runaway1718.bin` (2,146 B, sha256 `289847a0...a5f7d`, built for this batch from the #1715 generator; its Lua was not executed before the device run), `plugin-50x20.bin` (the #1673 fixture F4, `850f5dfc...0a60`), `home-1000-shelf.bin` (965 characters, 45,732,039 B, `95db6033...1923`).
- Not as written: the S-C row names a 485-character library; the run used the 965-character shelf (MC-10602). The pre-S-C comparison is the build's own knob `risu-measure-rtb-block=main`, not a build of `7e0535e23`.

## Results

| Row | Ticket | Result | Evidence |
|---|---|---|---|
| D-1 heavy-chat per-call Lua maxima, no notice | #1718 | PASS (soft bar; one launch, four sends) | `p2\result-devbatch1211-d1.md`, `sends.jsonl` |
| D-2 SYNC runaway handler | #1718 | PASS | `d2.jsonl`, `result-devbatch1211-d2.md` |
| D-2 ASYNC runaway (resumed step) | #1718 | PASS | same |
| D-2 CHUNK runaway | #1718 | INCONCLUSIVE for "notice about 5 s after send"; contained, recovers, next send works; about 60 s freeze per send | `d2.jsonl`, `d2c.jsonl` |
| D-2 CHUNK_SIBLING | #1718 | same as CHUNK | same |
| D-2 OK_CONTROL (no notice) | #1718 | INCONCLUSIVE (clean in 1 of 3 launches) | `d2.jsonl`, `d2c.jsonl` |
| F4 plugin import, 50 characters + 20 module stubs | #1767 | PASS (soft bar) | `result-devbatch1211-f4.md`, `f4-hooklog.json` |
| S-C module worker loads from the real bundle under the CSP | #1634 | PASS (export; restore leg NOT RUN) | `result-devbatch1211-sc1.md`, `sc-ring-1.json` |
| S-C longest main-thread block during .rtb export | #1634 | PASS (one run per arm, 965-character library) | `sc-lt-1.json`, `sc-lt-2.json` |
| S-C .rtb restore (check and install passes), worker and main | #1634 | NOT RUN | below |

Totals: 6 PASS, 3 INCONCLUSIVE (the two chunk rows and the control), 1 NOT RUN. No FAIL. No `device --claim` was recorded (the lease ended before the verdicts were written, and the INCONCLUSIVE and NOT RUN rows have no claim to make).

### #1718 D-1

One launch (`relaunch`, 20 s wait), HEAVY1462 opened, one cold and three warm sends, MEASURE build, mock LLM on reversed own port 6312 (reply 4,000 B in 4-byte chunks 5 ms apart). `notice` (the text "trigger script was stopped because it ran too long" in the page) was false in all four sends. Per-mode longest single Lua call (ms; the TL-1 baseline in `Agents/Findings-2026-12-11-1715-lua-memory.md` is the range over 9 warm sends, n=3 launches):

| mode | cold | warm 1 | warm 2 | warm 3 | TL-1 warm range |
|---|---|---|---|---|---|
| input | 171.3 | 111.7 | 133.6 | 137.0 | 112-143 (cold after release 174-210) |
| start | 74.5 | 65.5 | 67.9 | 64.1 | 47-92 |
| output | 80.6 | 72.1 | 75.2 | 105.3 | 67-98 |
| editOutput | 34.9 | 34.6 | 32.3 | 37.4 | 30-42 |
| editDisplay | 36.8 | 27.5 | 40.8 | 30.6 | 18-34 |

MEASURED. Ratio of this run's warm medians to the TL-1 medians: input 134/120 = 1.1, output 75/73 = 1.0, editOutput 34.6/32 = 1.1; every value is inside the TL-1 warm range except cold `input` (171.3, above the warm range and just below the after-release cold range 174-210), warm 3 `output` (105 against 98) and `editDisplay` warm 2 and cold (40.8 and 36.8 against 34). Send window busy time 65.1-68.1 s (TL-1 61-65 s); longest long task 1,026-1,509 ms (TL-1 median 1,066). The cap hook's overhead is therefore not visible at per-call level on this fixture. Limits: one launch (four sends) against a three-launch baseline measured on a different build; `clickToVisibleMs` was null in all four sends (the driver's "user message appears" poll never saw it), so click-to-visible is not reported; thermal TYPE_CPU 32.5. Reps 2 and 3 were not run (by design of the dispatch split; the 20-minute dispatch cap). The mock settings (4,000 B reply, 4-byte chunks, 5 ms) are those of TL-1, named in the brief; the D-1 mock log was not kept.

### #1718 D-2

Fresh `relaunch` per character, 15 s wait, open the chat, send `go` twice (the second about 47 s after the first where the first did not freeze). The driver (`d2b.mjs`, the first copy had a template-literal bug, superseded) polls the page's text every 200 ms for the notice and the mock reply, and a 200 ms heartbeat for UI liveness. The notice is read from the page text only; **no screenshot shows a notice or toast** (screenshots were taken at the end of each run, so none could show a notice; five were viewed, two in `d2` and three in `d2c`, and show the chat). MEASURED:

| character | send | notice in page text | reply | longest heartbeat gap | chat texts |
|---|---|---|---|---|---|
| RUNAWAY_SYNC | 1 | 5,220 ms (named) | 5,634 ms | 5,214 ms | 5 to 7 |
| RUNAWAY_SYNC | 2 | present at 0 (carried over) | carried over | 5,136 ms | 7 to 9 |
| RUNAWAY_ASYNC | 1 | 5,223 ms (named) | 5,828 ms | 5,222 ms | 5 to 7 |
| RUNAWAY_ASYNC | 2 | present at 1 ms | carried over | 5,182 ms | 7 to 9 |
| RUNAWAY_CHUNK | 1 | present at 1 ms (unnamed) | 61,248 ms | 20,402 ms | 5 to 7 |
| RUNAWAY_CHUNK | 2 | present at 1 ms (named) | carried over | 20,355 ms | 7 to 9 |
| RUNAWAY_CHUNK_SIBLING | 1 | present at 2 ms (unnamed) | 61,221 ms | 20,379 ms | 5 to 7 |
| RUNAWAY_CHUNK_SIBLING | 2 (rerun `d2c`; the first run's send 2 was killed by the runner's 900 s timeout and is not recorded) | present at 0 | carried over | 20,463 ms | 11 to 13 |

- SYNC and ASYNC: the handler is stopped after about 5.2 s (one long task of about 5.0-5.2 s and a heartbeat gap of 5.1-5.2 s), the notice text appears at that point, the send continues (the reply arrives about 0.4-0.6 s later), the page answers again, and the second send also stops after about 5 s and adds its two chat texts. "Notice about 5 s after send, send continues, UI recovers, next send works": met. PASS.
- CHUNK and CHUNK_SIBLING: each send held the page for about 50-60 s (long tasks 15, 10, 10, 10, 5 s; the 200 ms heartbeat produced 5-6 beats in 45 s), the reply arrived at about 61 s, and the second send froze again. This fits the "retry on every call" consequence the maintainer accepted (MC-10444, MC-10445): INFERENCE, from 50-60 s at 5 s per call, that a send makes 10 to 12 Lua calls each re-running the runaway chunk to its 5 s cap; no call counter was read. The magnitude (a minute per send) is a measurement here, not a ruling. The notice's time after Send is **not resolvable** for these rows: the text was already in the page when the driver started its clock (rerun `d2c`, which records `preNotice`: true for both CHUNK_SIBLING sends and the two sends of control launch 2; CHUNK itself was not rerun). INCONCLUSIVE for the 5 s notice timing; contained and recovering: MEASURED.
- OK_CONTROL (a card whose handler does a short computation): launch 1 (`d2`) showed a 20.3 s heartbeat gap, a 20.2 s long task, the unnamed notice text at 1 ms and the reply at 20.7 s; launch 2 (`d2c` r2) had the notice text already present before Send (`preNotice` true) with no freeze; launch 3 (`d2c` r3) was clean: no notice, no gap above 302 ms, both sends normal. INFERENCE for the cause, not tested: at launch the app reopens the chat that was open when it last ran, and in launches 1 and 2 that was a runaway card whose engine tripped (the previous run before r2 had ended inside CHUNK_SIBLING; r3's previous chat was the control itself). If so the control's launch-1 and launch-2 readings belong to the earlier card, not to OK_CONTROL's script. Not confirmed, and weaker for launch 1: in launch 1 the install was fresh (`pm clear` and import), and only the first (superseded) driver attempt had opened all five chats beforehand, in an order that was not recorded. INCONCLUSIVE for the control row (a clean control exists once, repeated for two sends).
- Not run: a screenshot of the notice while it is up; the `sleep` or request await in a chunk (the fixture's CHUNK_SIBLING awaits an in-Lua promise, the U-12b shape, because chunk level has no run id).

### #1767 F4

Fixture restored (Home "Characters (50)"), "Archive characters and modules at startup" already on, two cold restarts with 60 s waits, nothing opened, the new Settings layout turned on through the app. Passive CDP hooks installed after the last restart (`hooks.js`: `createImageBitmap`, `toBlob`, `toDataURL`, tauri `invoke`, long tasks, dialog text). MEASURED: tap `11:12:26.168Z`, final notice first read `11:12:58.809Z` (1 s poll): **32.6 s tap to notice** (T5-D3 on the pre-fix build: 181 s on phone 2; #1759: 111 s on phone 1). Notice: "Imported 50 memos, 50 thumbnails and 280 folders. Modules: 20 unloaded, 0 stayed loaded. If the plugin is still on, it may overwrite these changes. Turn it off." Hook log: `toBlob` 0 calls, `toDataURL` 50 calls (all `image/jpeg`, quality 0.82, 0-4 ms each, sum 12 ms), `createImageBitmap` 50 (sum 261 ms), 77 long tasks (51-143 ms, sum 7,995 ms). The progress text counted "Importing plugin data: N of 50" for the thumbnail stretch (1 s polls, about 3 s in total) and then "N of 70" (50 characters and 20 modules; the folder stretch of the #1759 reading, about 30 s); no "Still working." text. The soft bar ("well under 60 s") and the hard one ("no toBlob") are met. Limits: the archived state of the characters and module stubs is not observable in the UI (the notice's "20 unloaded" is the only consequence, as in T5-D3); peak heap is not measured here (the first device batch found `usedJSHeapSize` constant; this run's hook log carries no heap data); one run, one phone; thermal TYPE_CPU 35.5. PASS.

### #1634 S-C: .rtb export on the 965-character library

Settings > Backup & Files > "Save RisuTanium Backup (.rtb)", default options, ring on. Two exports on the same install: Export 1 default (worker), Export 2 with `risu-measure-rtb-block=main`. Both ended with "Backup saved to the location you chose." and the reopen check `written == reopened` (47,641,484 B and 47,641,483 B; the 1-byte difference is not explained here). MEASURED:

| | Export 1, default | Export 2, knob `main` |
|---|---|---|
| block note | `export rtb blocks worker=30 main=21` | `worker=0 main=51 reason=disabled` |
| tap to "export finished" | 39.05 s | 25.6 s |
| longest long task after the tap | 166 ms (next: 161, 152, 136, 128) | 525 ms (next: 482, 452, 427, 315) |
| PSS peak | 267.5 MB (baseline 196.5-197.5) | 257.7 MB (baseline 204.3 after Export 1) |

The module worker loaded from the real bundle under the app CSP and ran 30 blocks with no fallback reason; the other 21 bodies stayed on the main thread (INFERENCE: below the 256 KiB threshold the handoff names; not read from a counter). The longest main-thread block during the export fell from 525 ms to 166 ms on the same build and library. The wall times are not a comparison: both exports end in the Android save step (both ring lines name the downloads documents provider), and the maintainer's tap times were not recorded for either. INFERENCE: Export 1's wall time includes a save-dialog wait (the app's PSS fell from 204.7 to 138.6 MB and rose to 235.0 MB between the samples at 20:42:37.98 and 20:42:59.71 host time, the only trace of a window; Export 2 has no such trace); no screenshot caught the dialog, and the file name was not read. The ring could not be reset before Export 1 (`window.__risuImportPhases` exists only after the first note); the ring of Export 1 holds one pre-tap line (store2 clean-up) and its long-task list holds pre-tap tasks, so the figures here use only entries at or after the tap (the same holds for the first two entries of Export 2's list). Limits: one run per arm; one library (a 45,732,039 B `.bin`), not the 485-character 1.27 GiB mix; no baseline build of `7e0535e23` (MC-10602), so other S-C changes are not part of the comparison; the same install ran both exports, Export 2 second. PASS for the module worker and for the main-thread block as a soft bar.

**NOT RUN: restore.** The restore check and install passes (worker against the knob) need a host-readable `.rtb` for the CDP chooser. The exported file stayed in the Android save location the maintainer chose; its name was not read, and no folder listing is allowed. A later run needs either a screenshot of the save dialog (file name) followed by an exact-name `pull`, or an `.rtb` made on the PC.

## Proposed follow-ups (not filed)

1. A restore leg for #1634 S-C with the `.rtb` exported here (capture the save dialog file name, `pull` the exact name, restore with and without the knob).
2. A runaway chunk costs about 5 s per Lua call and a send makes about a dozen calls (about 60 s per send in these rows): a per-card switch to disable a script that keeps tripping (already noted under MC-10444) now has a measured cost.
3. A device row for the notice itself (screenshot while it is up, text, timing from Send) for chunk rows.
