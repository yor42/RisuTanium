# Findings: #1145 stage C device rows C-1..C-4 on a Note 9 (PR #1307)

Date: 2026-12-04. Values were read by value from `__risuAssetSaveMeter` over CDP. Raw run folders are outside the tree: `%TEMP%\risu-b715\c1145\dev\run1`, `run2`, `run3`.

## Build, install, device, lease

| Item | Value |
|---|---|
| Source | PR #1307 head `5f049a6b8e5d7a02a6d61900835f1a4eca832439`, built in a detached scratch worktree (`node_modules` junction; only the gitignored generated Android files copied in). `build-apk.ps1 -Kind release -Measure`: verdict pass. `git diff --ignore-cr-at-eol` empty (status showed only `AndroidManifest.xml` and `gradlew` eol churn) |
| APK sha256 unsigned (as built) | `134F9F4742053321F32643698688F4DE2A2F6767996CA6C7ACC751A9171D6FCF` |
| Device | Note 9 phone 2 (`2ac80128013f7ece`), synthetic profile, Wi-Fi off. Leases: `android-build` request `c1145-build` (released after the build), `note9` request `c1145-phone`. The reset helper `start` ran once (status ok); `end` stopped for lack of a start baseline in its run folder, and the lease was released unchecked (the next holder resets) |
| Fixtures | Stage B's synthetic fixtures (17 MiB, unique sizes, sha256 in `manifest.tsv`); left on the phone under their `b1145-` names |
| Rulings | MC-7320 (adb picker taps), MC-7481 (module, GPT-SoVITS mode and Studio, UI only) |

## Results

Each record's `size` and the sha256 in its `key` were checked against the manifest by the PR session.

| Row | Site | File | Record | Verdict |
|---|---|---|---|---|
| C-1 | Module editor, Assets tab, Add (`ModuleMenu.svelte`) | `b1145-d1-a.mp4` | native, `reason` null, ok, 172 ms, size and digest match | PASS |
| C-2 | Character settings (drawer > More > Character settings), Display, Additional assets, Add (`CharConfigPanel.svelte`) | `b1145-d1-b.mp4` | native, `reason` null, ok, 163 ms, match | PASS |
| C-3 | Character settings, Speech, GPT-SoVITS, Reference audio data (`CharConfigPanel.svelte`) | `b1145-m1.mp3` | native, `reason` null, ok, 145 ms, match | PASS |
| C-4 | Studio (Open in Studio), Display and assets, Assets tab, Add (`filePicker.ts` via `studioImport`) | `b1145-d1-c.mp4` | native, `reason` null, ok, 142 ms, match | PASS |

## Observations and leftovers

- The C-3 key is `assets/<digest>.png` for an mp3: the TTS site calls `saveAssetFromBlob(audio)` with no file name, so `assetKeyFor` falls back to `png`. That is the existing page-route behaviour of the site, not caused by stage C; the stored `fileName` still carries the real name. Not changed here.
- Run 1 reached C-1 only (it did not find the character settings); run 2 reached nothing new (it looked for a bottom tab strip that this layout lacks and opened the Studio Basic page). Run 3 used the source-derived routes. No run broke a guard rule; runs 1 and 2 made no saves beyond C-1.
- In-app changes left on phone 2 (synthetic profile): module `c1145-mod` with one asset, the character's TTS provider set to GPT-SoVITS (previous value empty), one asset added to the character and to the Studio asset list. The next lease holder's reset clears them.
- A foreign forward for the other Note 9's serial (`tcp:6271`) was seen and never used.
