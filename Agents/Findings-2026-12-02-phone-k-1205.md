# Findings: phone rows K-1, K-2, K-3 on PR #1195's APK (#1145 stage K)

Date 2026-12-02. Session: phone-k-1205 (phone device session 4, Sonnet orchestrator; one `sonnet-coder` device runner at a time, observations only). `Refs #1145` only; no closing keyword. PR #1195 (branch `claude/1145-k`) is not touched by this PR.
Raw files, per-dispatch result files (`d1-result.md`, `d2-result.md`, `d3-result.md`), tool outputs, sampler JSON and screenshots stay in `%TEMP%\risu-phone-k-1205\` (not committed). Runners recorded observations; lines marked JUDGMENT are this session's, everything else is an observation. The judgment against the handoff's acceptance is the last section.

Definitions are in `Agents/stages/1145/STAGE_K_HANDOFF.md` on PR #1195 ("Device rows owed", "APK build recipe for K's branch", "Acceptance for the merge"); the rows below were run exactly as defined there (channel helper, listener mode).

## Build, install, device, lease

| Item | Value |
|---|---|
| Source | `claude/1145-k` head `f40640c17d9f8c15aa19d2c2923b0fc2886e3a05` (PR #1195 head; `git rev-parse` equal) |
| Build | scratch worktree `%TEMP%\risu-b715\k1145-apk` (detached, `node_modules` junction, only the gitignored generated Kotlin and `proguard-tauri.pro` copied in); `build-apk.ps1 -Kind release`, verdict pass; `result.json` `commit.dirty` false (the install step's own `result.json` records `dirty` true: the same tauri-rewritten line endings), `git diff --ignore-cr-at-eol` empty (`git status` showed only the tauri-rewritten `AndroidManifest.xml` and `gradlew` line endings) |
| sha256 unsigned (as built) | `C06064E5328BDD370B174734F237167B1ABAFA913F31170EE54AF6A6B92E06E8` |
| sha256 signed (test key, installed) | `343CBDE31B8AF4B5E3249CA04CDFC1AD8BC9C606D8F4FBDB23309DE780A1FD06`; the device `base.apk` hash read back with `sha256sum` and with `apk-readback` (`match=yes` at the start and end of every dispatch) equals it |
| Signing | persistent TEST key (certificate sha256 `69c387cd...29aaf`); MEASUREMENT/TEST build, not for the release key; `sign-install.ps1` installed over the existing app with no signer mismatch (`debuggable=False`) |
| Device | Note 9 phone 2, SM-N960N, serial `2ac80128013f7ece`, Android 10, WebView Chrome/156.0.8078.47, viewport 411x773 CSS px; Fold 7 and Tab S9 not touched |
| Leases | `android-build` request `k1205-build` (released after the build), then `note9` request `k1205-phone` (grant: phone 2; ports 6310-6314 used, CDP forward 6311); helper `start` and `end` with the same run folder; `end` answered `status ok, needsReset false, released`. No `--clean` flag exists in this checkout's helper. The heavy-job slot A was taken for the build and released |
| Wi-Fi | `wifi_enabled=off associated=no validated=no` at the start, before every launch and pick, and at the end (MC-5242); `reverse --list` and `forward --list` empty at the start and end of every dispatch (own forward 6311 created and removed by the runner) |
| Bridge mode | `listener` in every run (`window.__risuTaniumHost`); the legacy object was not exercised (as the handoff says) |

The scratch build worktree was removed after the runs (junction removed non-recursively first).

## Fixtures (synthetic)

All pushed through `fixture-push.ps1` (device sha256 verified) or guard `push`, in `/sdcard/Download`: `k1205-a-0..2.bin` (1,048,583 / 2,621,447 / 4,194,301 B); `k1205-b-00..63.bin` (65,536 + i x 3001 B); `k1205-m-0..2.wav` (20,140 / 36,140 / 52,140 B valid PCM WAV, media-scan broadcast sent); `k1205-dir/k1205-c-00..63.bin` (a copy of the b set: same bytes, so the same sizes, in a dedicated folder). Each `.bin` starts with the text `K1205 <name> idx=<i> seed=<n>` and then deterministic pseudo-random bytes. All removed by exact name at the end (67 + 3 + 64 files, then the folder with `rmdir`); absence confirmed by exact `ls` for each name and for the folder.

## Method (what each tool recorded)

Per pick: an `<input type=file multiple>` and `arm(token)` in the same evaluate (userGesture), the picker operated by one `input tap` per step after a guard screencap of that step (viewed only cropped; the fixtures were reached by the picker's own search for the exact fixture name, or for the name of the synthetic folder), then `change` read back (`input.files.length`, sizes, names), `takeAll(token)` twice (the second must be `[]`), and for every link `native_import_open_uri` then `native_import_sample(offset 0)`, each timed with `performance.now()`. K-2 compared the first 4096 bytes of `input.files[i]` (`slice(0,4096).arrayBuffer()`) byte for byte with the decoded sample window of link i; for the `.bin` fixtures the header index (`idx:seed`) of link and file was also compared (equal in every row where it printed; in the first dispatch the print regex was broken, so ids printed `null` there and byte equality is the evidence). Each open replaces the previous job; the last job was closed after each sample. No import was running (app idle on Home, no progress element).

## K-1 and K-2 per provider

Provider identified only by the authority of the returned links.

| Provider (authority) | Pick | `input.files.length` | `takeAll` links | second `takeAll` | order equal (bytes, count of pairs) | open+sample ok | timings |
|---|---|---|---|---|---|---|---|
| Documents: `com.android.externalstorage.documents` (picker root "Galaxy Note9"; no root named "Documents" was offered) | 3 files (search) | 3 | 3 | `[]` | 3 of 3, sizes equal 3 of 3 | 3/3 at 4 s, 100 s, 201 s, 380 s after takeAll | max open 59 ms, max sample 12 ms; takeAll 14 ms |
| Documents | 64 files (folder `k1205-dir`, picker "Select all") | 64 | 64 | `[]` | 64 of 64, sizes equal 64 of 64 | 64/64 at 8 s, 26 s, 275 s | max open 29 / 54 / 44 ms, max sample 18 / 13 / 13 ms; takeAll 10 ms; longest link 104 chars |
| Downloads: `com.android.providers.downloads.documents` | 3 files (search) | 3 | 3 | `[]` | 3 of 3, sizes equal 3 of 3 | 3/3 at 1 s, 124 s, 295 s (the 30 s sample was missed) | max open 37 ms, max sample 12 ms; takeAll 22 ms |
| Downloads | 64 files (folder `k1205-dir`, "Select all") | 64 | 64 | `[]` | 64 of 64, sizes equal 64 of 64 | 64/64 at 7 s, 27 s, 289 s | max open 27 / 25 / 83 ms, max sample 18 / 13 / 16 ms; takeAll 13 ms; longest link 132 chars |
| Media documents: `com.android.providers.media.documents` (picker root "Audio", the 3 WAV files) | 3 files (search) | 3 | 3 | `[]` | 3 of 3 (ids print `null` for WAV; byte equality only), sizes equal 3 of 3 | 3/3 at 1 s and 27 s; the 5 min sample was NOT RUN | max open 33 ms, max sample 11 ms; takeAll 9 ms; links 69 chars |

Extra observations:

- Search-based 64-file picks: on Downloads the search list was scrolled to its end and held only 25 rows (`k1205-b-00` to `k1205-b-24`); on Documents (Galaxy Note9) "Select all" read "24 selected" and still did after one scroll retry (the 25-row end of that list was not read separately). In both, `k1205-b-05` was absent from the selection although it exists on the device with the manifest sha256 (checked in the Downloads dispatch). The same 24 files came back with the same count of links (`input.files.length` 24, 24 links, order equal 24 of 24; open+sample ok on Downloads at 3 s, 35 s and 304 s and on Documents at 6 s, 15 s, 116 s and 295 s after takeAll). The cause is the picker's search listing, not the K code; the 64-file case was therefore run through a folder (rows above). INFERENCE: users picking from a search result can never reach more files than the picker lists.
- The picker's "Select all" on a folder gave 64 selected on both providers; `input.files.length` was 64 and link count 64 on both.
- The order of the links equals the order of `input.files` in every run (every pair equal), including the 64-file folder picks on both providers.
- Link shape: the Downloads links percent-encode the raw path (`content://com.android.providers.downloads.documents/document/raw%3A...`, up to 132 characters); the other providers' links are 69-104 characters. All under the 4096-character cap.
- `takeAll` answered within 9-28 ms in every run; the second `takeAll` after it was `[]` in every run (one-shot).

## K-3 per provider

| Provider | Pick | `takeAll` | `take` (fresh token, non-multiple input) |
|---|---|---|---|
| Documents (externalstorage) | 1 file via the multiple input: `input.files.length` 1, `takeAll` 1 link, second `takeAll` `[]`, link opens and samples (open 17 ms, sample 8 ms, bytes equal) | as left | after one stray first attempt (see deviations), one retry: `take` returned a string (91 chars, authority externalstorage), open ok size 1,048,583, sample base64 length 5464, `take` again `null` |
| Downloads | 1 file via the multiple input: 1 link, second `takeAll` `[]`, open 41 ms, sample 7 ms, bytes equal | as left | `take` returned a string (119 chars, authority downloads), open ok size 2,621,447, sample base64 length 5464, `take` again `null` |
| Media (Audio) | NOT RUN (1 file) | | NOT RUN |

## Deviations (named)

1. Provider roots: the picker's root list was Recent, Images, Videos, Audio, Downloads and the internal-storage root named "Galaxy Note9" (plus Bug reports and Gallery in the first run). There is no root named "Documents", so the Documents provider was reached through "Galaxy Note9" (authority externalstorage). The Downloads root and the Audio root were each opened from the roots drawer (root names only).
2. d1: the first `arm-t` showed no picker, so the next steps (one tap, `input text`, Enter) went into the app and opened its Menu panel; one tap closed it. No other app, Settings or lock screen was involved. The tools `takeall-*.js` and `take-t.js` had a regex literal error (runner fixed copies; the originals were then fixed). The first dispatch printed `null` link ids (regex bug, fixed afterwards).
3. d2: the picker first opened on "Galaxy Note9", so the Downloads leg switched once through the drawer (the brief said not to switch roots; the switch was needed to reach the provider). One guard call at the start omitted `--serial` and sent nothing. One `shell screencap -p /sdcard/d2s1.png` (not the guard's `exec-out` form) ran while the picker was open; the file was never opened and was removed by exact name. One tap meant for the picker's menu button landed on the app's own Home menu button, with no effect. The Downloads 3-file `~30 s` sample was missed (taken at 124 s). Part 2's first `arm-a` showed no picker and was run once more.
4. d3: the late Documents sample ran at 275 s, short of 300 s. In d3 the Downloads leg's picker opened on "Audio" and the Documents leg's picker opened inside the `k1205-dir` view of Downloads, so each needed one roots-drawer switch (to Downloads, and to "Galaxy Note9"); in d2 one `exec-out screencap` call exited 2 (usage, nothing captured) before the `--out` form, and the Audio leg needed a drawer switch to the Audio root. After the d1 stray input the app state beyond the Menu panel was not observed; the Documents grid below its header was not viewed in d3.
5. The runners' uncropped screenshots (picker frames taken before a search filter was applied) stay unopened in `%TEMP%\risu-phone-k-1205\d1`, `d2` and `d3`; the folder rule banned viewing them and no screenshot is committed.
6. Not run: the legacy bridge object (needs a debug build with `FORCE_LEGACY_BRIDGES`, not owed), the media provider's 5 min sample and its K-3, a second Documents-category root (none offered).
7. 30 s and 5 min times are measured from each pick's own `takeAll`; the Documents 3-file re-samples ran at 100 s, 201 s and 380 s instead of 30 s and 300 s because the picker work for the next pick ran between them, so the 30 s mark for that 3-file pick was not sampled, but the 64-file Documents pick was sampled at 26 s and 275 s.

## State left

Installed: the K-branch TEST build (signed sha256 `343CBDE3...A1FD06`, test key; not a NORMAL build of origin/main), app in the foreground on Home with the earlier disposable synthetic profile; the previous state was the 1204 MEASURE + feature build of origin/main, so the phone now carries a different test build. No `pm clear` and no install other than the first. Files removed by exact name (absent by exact `ls`), forwards and reverses empty, `net-status` off at the end, helper `end` run with the same run folder as `start` (`needsReset false`), lease released. Host fixtures, build outputs (`%TEMP%\risu-b715\k1145-apk-out`) and the result directories stay in `%TEMP%`.

## JUDGMENT against the handoff's acceptance (lane A decides the merge)

- **K-1 (open and sample): PASS for Documents (externalstorage) and for Downloads (downloads.documents)**: `takeAll` returned 3 and 64 links (3 and 64 `input.files`), every link opened and sampled at once and at about 30 s, and at 275-380 s ("about 5 min") the outcome is also pass (3/3 and 64/64) on both providers. The 30 s mark itself was NOT sampled for the 3-file picks (first re-samples at 100 s on Documents and 124 s on Downloads); it is carried by the 64-file folder picks (26 s and 27 s) and the 24-file picks (15 s and 35 s). Media documents (`media.documents`): `takeAll` returned the 3 links; open and sample ok at once and at 27 s; the 5 min mark was not sampled (NOT RUN).
- **K-2 (DB-7 count and order): PASS for Documents, Downloads and media documents** on the picks run: link count equals `input.files.length`, and every link's first 4096 bytes equal the matching `input.files[i]` window, for 3 files on all three providers and for 64 files on Documents and Downloads. The picks reached through a search list held 24 (b-05 not offered by the picker) and were equal in order and count too; this is the picker's own list limit and is not a K defect.
- **K-3 (one file through the multi chooser): PASS for Documents and Downloads**: `takeAll` returns exactly 1 link that opens and samples; a fresh token with a non-multiple input answers the same single link through `take`. Media: NOT RUN.
- Acceptance for the merge ("K-1 and K-2 pass for at least the Documents provider with K-3 recorded"): met on this APK, subject to lane A's own reading of the Gate 2 verdict. The inputs for the handoff's "stateless fill" branch of the decision rule (which needs all three providers) are complete for Documents and Downloads (order equal, 64-file case reached, grants held for about 5 min) and PARTIAL for media documents: only a 3-file pick sampled to 27 s, with no 64-file pick, no 5 min sample and no K-3.
- Owed rows left: media 5 min sample and K-3; the legacy bridge object (JVM test only, as the handoff says).
