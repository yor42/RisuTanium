# Device run DQ-R9 findings (2026-11-30)

Observations of the DQ-R9 device rows on one Note 9 (SM-N960N, phone 2): row A (#706 stage c, PR #1075), row B (#1033 stage B: D1, D2, D5, D6, D7, D3, R1), row C (#1067, PR #1079), row D (#1074, Home header reading) and row E (#1043 B2, PR #1071). Brief: `%TEMP%\risu-dq9\device-brief-dq-r9.md` (with its RUN-2a addendum). Nothing is closed here and no row is judged PASS or FAIL: lane A and the maintainer judge. Refs #706, refs #1033, refs #1074, refs #1043.

Evidence lives in `%TEMP%\risu-dq9dev\` (result files `dq-r9-run1-result.md`, `dq-r9-run2a-result.md`, `dq-r9-run3a-result.md`, `dq-r9-run3b-result.md`, `dq-r9-run3c-result.md`, `dq-r9-run3d-result.md`; per-run folders `run1`, `run2a`, `run3a` to `run3d` with screenshots, JSON, ring snapshots, poll logs and `adb-commands.log`). The device session read every result file and viewed the Home header screenshots itself (see row D). All other claims are the runners' observations; an independent doc-verifier checks the consequential ones against those files.

## Evidence: builds, device, lease

- Source: `origin/main` `6de988559e9bcb806bf680a36a676d758ac411a8` (contains #1075, #1079 and #1071). Both builds were made in detached scratch worktrees (`.claude/worktrees/dq-r9-build`, `dq-r9-build-m`) with only the gitignored generated Android files copied in; both `result.json` read `commit.head` equal to that and `dirty=false`.
- NORMAL build: unsigned sha256 `9B1BC62531E331BC3EFCC1680A5C63B004A60315258919BA7DBF852EEA388157`; test-key signed sha256 `5d859a8d1dc51d0b5b80d0794a43de82d8125e746e07175f0b8a97915acedda5`. MEASURE build (`VITE_RISU_MEASURE=1`): unsigned `BCCE7AA14B70454F26C5C53287D65C56DEC35956946D04F4859188FBE6A96BF8`; test-key signed `192722bf901feac1a7a2abcca8657e42055ff5e71270527cc193c820928c78ff`. Test certificate `69c387cd7c3fbc161f5551228da6049d91ef044e347c972e1a84a38b69a29aaf`. `apk-readback` of the device `base.apk` matched the signed sha (`match=yes`) at the end of every run (NORMAL for runs 1 and 2a, MEASURE for runs 3a to 3d). The wry version resolved in the build worktree's `src-tauri/Cargo.lock` is `0.57.4` (`apk-n\wry-lock.txt`).
- Phone: Note 9 SM-N960N, serial `2ac80128013f7ece` (phone 2), identified by model; the Fold 7 and the Tab S9 were not touched. WebView Chrome/156.0.8078.47, viewport 411x773, DPR 2.625. Wi-Fi `net-status` read `wifi_enabled=off associated=no validated=no` at the start of every dispatch, before each launch and at the end (final reading after run 3d: the same). `reverse --list` and `forward --list` were empty at every end. No guard exit 89, 95, 97 or 99 occurred.
- Runner route: `sonnet-coder` with the written ruling "maintainer ruling: Note 9 guard is full control for this run" (the `device-runner` agent type was refused by the dispatch hook). Six dispatches (`dq-r9-run1`, `run2a`, `run3a`, `run3b`, `run3c`, `run3d`), each registered with its own `note9` lease request (`dq-r9-device` to `dq-r9-device6`). The brief and scratch scripts are under `%TEMP%\risu-dq9\` and are not committed.
- Lease end state: every dispatch's helper `workflow-device-reset.mjs end` released its own lease (`released: released`, `needsReset: false`); no runner called `lease-release`. After run 3d `lease-status` shows phone 2 `busy: false, holder: null`. The `android-build` lease had already been released after the builds.
- Fixtures: `r9-presets.bin` (265,748 bytes, sha256 `7605a6c81fc8dd589989a10f8e0a76e087df8ab9ad079233bad3e3abe8b8ed46`), `vectors.bin` (1,050,007 bytes, sha256 `4F6AB44EE876EE6B5F8C39FB9C935C6E78908B58F23E5ECCEBBA90FFBBEA9476`) and `spike.bin` (1,563,824,386 bytes, sha256 `9FEC7322E51FE2A483351DDC69CB6A88FBCF1C2BDE06B629880DA8CC88C9B502`) were each checked by sha256 on the PC and on the device before use. All three were removed from the device by exact name and absence confirmed (`ls` reports no such file; `/sdcard/Documents/risu-dq9` empty).
- Final phone state: MEASURE build installed, profile = the last D3 arm's first-run profile after the spike copy, no measure keys in localStorage.

## Deviations (stated plainly)

1. Lease expiry during the build: the `android-build` lease reported `expired` when the device session released it, despite a renew loop (the two build steps took 437.66 s and 379.93 s per their `buildesult.json`; the wait around them was longer; no result file records the expiry time). The artifacts were fresh and their shas are the ones in the dispatches; the phone leases were all live under the helper `start`. Both `signesult.json` files read `dirty: true` and the MEASURE one reads head `6462bc12e` because `sign-install.ps1` ran in the main checkout; `dirty=false` and the head above are the build step's own readings.
2. Token handling: the run-2a prompt carried the placeholder `TOKENHERE`; the first two tokens that runner used (the placeholder, then a mistyped one in a corrective message from the device session) were refused and the third worked. In run 1 the runner wrote the real token into a scratch helper once and overwrote it with a token-free version at once. The token never reached the repository; the scratch file is under `%TEMP%`.
3. Brief premises that did not hold, corrected during the run: the Studio Ooba args section appears only with the app-wide "Ooba Mode" switch on (Settings > Chat Bot > Model), so A2 ran again as A2b; on the NORMAL build `window.__TAURI_INTERNALS__.invoke` is non-writable, so the invoke recorder could not be installed, and `__risuImportPhases` does not exist there; `adb pull` and in-page `plugin:fs|read_file` are impossible (non-debuggable build, ACL refusal), so no asset sha256 table exists for any import row; two confirm boxes come before the native picker (`spike.bin` has a third, "may take about 10 minutes", after the picker); the ring records only with `localStorage['risu-measure-import']='on'` (the brief named only the workers and identity knobs); the helper `start` re-installs the MEASURE APK; `--own-ports` takes a comma list.
4. Build kind for the route rows: D1 on the NORMAL build could not show which route ran, so the D1/R1 re-observation, D7, D5, D6 and D3 ran on the MEASURE build, a different build kind from the NORMAL build. The A, C, D and E rows and the first D1 and D2 ran on the NORMAL build.
5. D2 stopped at the open step. D6 ran after a `pm clear` rather than against a large existing profile (see D6).
6. In runs 3a to 3d each `pm clear` was followed by first-run onboarding passed by UI ("Skip setup", no key), which set `db.aiModel` to `claude-sonnet-4-6` in those profiles (run 1 used the Restore-a-backup path instead). A late first-run box swallowed a prep step once in run 3b (arm 2) and once in run 3c (arm 1); each time the runner killed its own stray poller. In 3b the runner then tapped OK and Skip and continued on the same freshly cleared profile; in 3c it re-ran on a fresh `pm clear`. No input reached another app.
7. A CDP frame and the guard frame of the same screen were never taken at the same instant (the guard screencap is a second process, about 1.5 to 2.5 s after the CDP shot).

## Row A: Studio preset form (#706 stage c, PR #1075), NORMAL build

Evidence: `run1\a*.json`, `a*.png`, `run2a\a2b-*.png`.

- A1 (`R9 tg-webui`, `textgen_webui`): the Studio form "Provider settings" lists "Ooba parameters: Not set in this preset. Shows the current values; the first edit saves all of them to this preset." and 12 parameters (Repetition Penalty 1.15, Length Penalty 1.00, Top K 20, Top P 0.90, Typical P 1.00, Top A 0.00, No Repeat n-gram Size 0, Do Sample, Add BOS Token, Ban EOS Token, Skip Special Tokens, Use Name Prefix), then "API type". Before the edit `botPresets[1].ooba` was undefined. After setting Top K to 37 and toggling Use Name Prefix, `botPresets[1].ooba` held 24 keys with `top_k 37` and `formating.useName true`. "Use in chats" on `R9 plain` and back on `R9 tg-webui` (Studio > Manage presets; `R9 plain` was already active at the start): the stored values stayed 37 and true; the working `db.ooba` was 20 and false while `R9 plain` was active and 37 and true when `R9 tg-webui` was active again; the form showed Top K 37 with Use Name Prefix checked and the "Not set" note gone.
- A2 on the original brief: the `R9 ooba-proxy` form showed no Ooba args section and `db.reverseProxyOobaMode` was undefined (deviation 3). A2b (run 2a): with the "Ooba Mode" switch on in Settings, the Studio "Ooba Settings" section appeared: one "Ooba mode" select (Instruct) and 36 optional-arg rows, all unchecked. Toggling `top_k` stored `top_k: 0` (on), `top_k: null` (off) and `top_k: 0` (on again) in both the working and the stored preset. After `am force-stop` and relaunch the stored and working args were `{mode:'instruct', top_k:0}` and the form showed only the `top_k` box checked of 36. The switch was returned to off. The stored preset's `reverseProxyOobaMode` stayed undefined throughout.
- A3 (classic Ooba settings page, `R9 tg-webui` active): the page listed the same rows (plus Custom Stop Words and Chat Formating) and the Top K slider changed 37 to 42; `db.ooba.top_k` and `botPresets[1].ooba.top_k` both read 42, and the Studio form later showed 42.

## Row C: NovelAI preset switch (#1067, PR #1079), NORMAL build

Evidence: `run1\c1-*.json`, `c2-*.json`, `c2-*.png`.

- C1: the stored `R9 NAI` preset had 13 `NAISettings` keys (no `cfg_scale`, `mirostat_tau`, `mirostat_lr`) and 12 top-level keys. After switching to it and away to `R9 plain`, read at 2 s and at 12 s: still the same 13 `NAISettings` keys with `topK 12`; the stored preset's top-level key count was 41 (12 before). The working `db.NAIsettings` had 16 keys throughout.
- C2: Top K edited 12 to 14 on `R9 NAI`; after switching away the stored `NAISettings` had 13 keys, `topK 14`, and still no `cfg_scale`, `mirostat_tau` or `mirostat_lr`. Switching back showed 14.

## Row D: Home header band reading (#1074), NORMAL build

Evidence: `run1\d-home-dom.json`, `d-home-30s-dom.json`, `d-home-cdp.png`, `d-home-guard.png`, `d-home-30s-*.png`, `d-bandscan.json`.

- `[data-part=home-topbar]` rect x 0, y 0, w 411.43, h 168 (bottom 168); the next element starts at y 168, w 411.43, h 605.71. Identical in the two frames 30 s apart. `document.getAnimations().length` 0; `visualViewport` scale 1, 411.43 x 773.71, offsets 0; DPR 2.625; innerWidth/innerHeight 411/773. Per-element transform, zoom, will-change, contain, content-visibility and filter values are in the two dom JSON files.
- Screenshots: the CDP frames are 1082x2032 and the guard frames 1080x2220 (status and navigation bars included). Viewed by the device session: in `d-home-cdp.png` the header band looks about 110 px tall with a large blank area below it, while `d-home-guard.png` shows the band at its normal size. The runner's pixel scan (`d-bandscan.json`) found one uniform background colour (21,24,54) at the sampled columns and so could not measure the painted band height from background change. The rect reading (168 css px = 441 device px) and the CDP screenshot therefore disagree about the band as painted, and the frames were not simultaneous. No conclusion is drawn here.

## Row E: `studioAssetPoolWarning` toast (B2, PR #1071), NORMAL build

Evidence: `run1\e1-toast.json`, `e1r-toast.json`, `e1-toast-cdp-1.png`, `e1-toast-guard.png`, `e1r-*.png`.

- The "Remove extras" button (not "Remove extra copies") removed one duplicate. Toast text: "Removed 1 extra copies of smile" with the sub line "Kept the first copy Older messages may show a different picture from this name" (115 and 78 characters; no punctuation between "copy" and "Older" in the DOM text), plus Undo and Close buttons.
- Rects (CSS px): `.toast-stack` x 43.43, y 519.42, w 360, h 166.30; sub line x 56.19, y 589.36, w 209.39, h 87.98, four lines at line-height 22 px. scrollWidth equals clientWidth for the stack (360), toast (360) and sub line (209); scrollHeight/clientHeight is 171/166 for the stack and equal for the others. Computed white-space `normal`, overflow `visible`, text-overflow `clip`, line-clamp none. The guard screenshot shows the whole text wrapped (message on two lines, sub line on four) with no cut-off, overlapping the asset rows below. A repeat gave the same numbers. The toast lifetime was not timed. History Undo restored the asset count to 3 each time.

## Row B: #1033 stage B

### D1 and R1, hand pick in Load Backup (the brief's LISTENER mode, the default; the result files do not name the mode)

- NORMAL build (run 2a): the route could not be observed: the invoke recorder cannot be installed, the page's `performance` resource entries had no `native_import` entries, and a pid-filtered logcat (236 lines) had no import lines. The pick of `vectors.bin` ended with two message boxes: the skipped `.hidden.png` asset, and one skipped inlay part (`risu-inlay-ffff...ffff-0.part`). `plugin:fs|read_dir` of `assets` listed 8 names and 0 `risu-write-*.tmp`; no sha table.
- MEASURE build (run 3a), no knob set: the ring (`run3a\d1-ring-2.json`) recorded `native route: copy started, 13 entries, workers 1` at 64103 ms and `native route: copy ended done, written 2 present 6 invalid 1` at 64660 ms (557 ms), then the normal database import notes through `import committed`. The same two message boxes appeared; `assets` listing: 8 names, 0 tmp. The build's wry version is 0.57.4 (above). Route evidence exists only for the MEASURE build (same source head, `VITE_RISU_MEASURE=1`), not for the NORMAL build itself.

### D2, opened route from Samsung My Files

My Files (`com.sec.android.app.myfiles`) listed `vectors.bin`, but tapping it raised the system dialog "Search the Play Store? You don't have any apps that can open this type of file" (Cancel / Search); there was no "Open with" list and no RisuTanium option. Cancel was tapped and the row stopped there (`run2a\d2-04-open.png`).

### D5, reload mid-copy (`spike.bin`, MEASURE build)

Evidence: `run3a\d5-*.png`, ring JSON files, `d5-ls-after.json`.

- After the pick and the third confirm the ring showed `native route: copy started, 17076 entries, workers 1` and the progress sheet counted up (622.4 of 1487.7 MiB at the last poll before the reload). `location.reload()` about 47 s after the third confirm (about 43 s after the ring's `copy started`) (no `beforeunload` dialog fired) was followed by a bottom sheet "Finishing an interrupted restore", step "Copy files", counter 738.1 of 1491.4 MiB, with no button on the card; the counter rose to 1468.8 MiB, then the card was replaced by a message box: "The backup restore was interrupted. Your data is unchanged. Restore the same backup file again to finish." The native copy therefore ran on after the reload. After the message: `assets` held 17078 names, 0 `risu-write-*.tmp`; the database was unchanged. The ring did not survive the reload.
- The second hand pick of the same file: ring `native route: copy ended done, written 0 present 17070 invalid 0` (about 11.1 s); the database then held the file's 2 presets and 20 characters. The counts appear only in the ring note, not in a message box.

### D6, kill mid-copy (`spike.bin`, MEASURE build)

Evidence: `run3b\d6-*`, `d6-poll.log`, `d6-04-relaunch.png`.

- Run after `pm clear` and onboarding: the profile before the pick was the clean first-run profile (preset "New Preset", 0 characters, `assets` empty, 0 tmp), not the large spike profile that existed before the `pm clear`. `am force-stop` was issued at the first progress reading (8.6 of 1487.7 MiB), 2.8 s after the third confirm. After relaunch: `assets` held 162 names (all 64-hex names), 0 `risu-write-*.tmp` (unchanged 5 s later); the database was unchanged ("New Preset", 0 characters); no reattach or recovery card; the app showed Home.

### D7, identity mismatch (`vectors.bin`, MEASURE build)

With `risu-measure-native-identity=mismatch` the ring showed `native route: sample mismatch` (192804 ms) and no `copy started` note; the import then went through the normal path (`assets copied`, `import committed`). The same two message boxes. The `assets` listing before and after: the same 8 names, 0 tmp. The key was removed afterwards.

### D3, copy phase by worker count (`spike.bin`, MEASURE build)

Nine runs in the planned order 1,4,2,4,2,1,2,1,4, each after `pm clear`, 17,076 entries, 1,563,824,386 bytes; the `copy ended` note was `written 17070 present 0 invalid 0` in all nine. Copy phase = ring `copy started` to `copy ended`; runs listed in execution order per arm.

| Workers | Copy ms | ms per file | MB/s | TOTAL PSS KB at half size | Stalls over 2 s |
|---|---|---|---|---|---|
| 1 | 116774, 116195, 116564 | 6.84, 6.80, 6.83 | 13.39, 13.46, 13.42 | 228521, 219874, 230585 | none |
| 2 | 69454, 68756, 68996 | 4.07, 4.03, 4.04 | 22.52, 22.74, 22.67 | 244110, 238307, 224044 | none |
| 4 | 45997, 45483, 44978 | 2.69, 2.66, 2.63 | 34.00, 34.38, 34.77 | 252653, 244012, 248881 | none |

- Battery was 100 % in every run; temperature read 33.0 to 34.5 C at the start and 33.2 to 34.7 C at the end. `dumpsys meminfo io.github.yor42.risutanium` listed exactly one process row (the app pid) in every run, with `WebViews: 1`; no second sandbox-renderer row appears.
- `performance.memory` and the ring `heapMiB` field were constant within a run and differed strongly between runs of the same arm (for example 104, 150 and 45 MiB with 1 worker); `Runtime.getHeapUsage` used size was 26.9 to 29.5 MB at copy started in every run. Per-run App Summary rows (Java, Native, Graphics) are in `dq-r9-run3b-result.md` (arm 1 only), `dq-r9-run3c-result.md` and `dq-r9-run3d-result.md`.
- The database import after the copy was not followed to its end in the D3 runs. No median or decision is applied here; lane A applies the stage handoff's rule.

## For lane A (not judgements)

- S1 question: the D1 hand pick took the native route in LISTENER mode on the MEASURE build (ring `copy started`, workers 1). On the NORMAL build the route was not observable with the means available; an observation on that build needs a means other than the ring or the invoke recorder.
- D5 ended with the "interrupted" message although the copy counter reached 1468.8 of 1491.4 MiB; the second pick then found all 17070 files present.
- D6: no `risu-write-*.tmp` after the kill; 162 hex-named files remained in `assets`.
- Not done: the asset sha256 comparison with `expected-stored.json` (impossible in a release build), D2 (no Open-with option), D1L, any NORMAL-build route observation.
