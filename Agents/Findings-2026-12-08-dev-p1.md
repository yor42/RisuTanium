# Device batch P1 findings (phone 1, 2026-12-08)

Branch `claude/dev-p1-1208`, MC block 9340..9349. Raw per-run results (verbatim tester files): [Findings-2026-12-08-dev-p1-raw.md](Findings-2026-12-08-dev-p1-raw.md). Refs only: this PR closes nothing. Perf numbers are soft targets (MC-7895); correctness rows are binding.

## Setup facts

| Item | Value |
|---|---|
| Device | Samsung SM-N960N (Note 9, Exynos 9810, Android 10), serial `29f3cde9193f7ece` (phone 1); WebView Chrome/156.0.8078.47 |
| Build | Release APK of `a3ab3a1af` (origin/main at batch start), built in worktree `dev-p1-build` with `build-apk.ps1`; signed and installed with `sign-install.ps1` (orchestrator records `build/result.json`, `install/result.json` in scratch; not in the raw file); installed base APK sha256 `E447847DE7B477D09920EE7F425CDADCE01F1E5C1E3EA84D07F50E6347FB2E32` (read back in runs 2, 3a2, 4 and by `sha256sum` in run 3c; run 3b did not re-read it) |
| Build kind | Normal release build: no measurement rings (`window.__risuImportPhases` read `undefined` in run 3a2) |
| Network block | Wi-Fi off; `net-status` read `wifi_enabled=off associated=no validated=no` at the start and end of every run, before launch in runs D10, 2, 2b and 3b (run 4 took none before launch), and again at batch end |
| Data | Synthetic only (fixtures `cp1-*`, removed by exact name after every run; `ls` confirmed absent) |
| Lease | Phone 1 acquired through the lease verbs; android-build lease taken and released first for the build (lock order). Released once by the orchestrator after the end net-status reading |

## Per-row verdicts

| # | Row | Verdict | Evidence (raw file section) |
|---|---|---|---|
| 1 | #1268 D10: fixed loopback redirect constant, browser address copy | PASS | `d10/result.md` |
| 2a | #1282 B: cleartext loopback relay via the app request path | PASS | `run2`, `run2b` |
| 2b | #1282 B: `response_format` json_schema through the app path | PASS (valid schema) / FINDING (empty schema) | `run2b`, `run2` |
| 2c | #1282 B: page-level WebView fetch to the relay | FAIL (20/20 blocked from origin http://tauri.localhost) | `run2` step 4 |
| 3a | DV-S8-2: .rtb export, target deleted mid-export | PASS (observed notice, no false success) | `run3a2` |
| 3b | R2 export 1 PSS (`.bin`) | MEASURED | `run3a2` |
| 3c | R5 chat open, N10000 (true cold n=2; n=3 after launch-restore) and N30, N600 (all after launch-restore) | MEASURED | `run3b` |
| 3d | #372 TalkBack focus after the import pick (20 MB card) | INCONCLUSIVE (a11y focus probe returned null at all 193 samples) | `run3c` |
| 4a | #1524 Add Character > Import Character (pick a card PNG) | PASS | `run4` A1 |
| 4b | #1524 same, picker cancelled with Back | PASS | `run4` A2 |
| 4c | #1524 Trigger V2 `.json` import | PASS | `run4` B1 |
| 4d | #1524 Trigger V2 import, picker cancelled with Back | PASS | `run4` B2 |

### Row 1: D10 PASS
The authorize URL opened by `am start -a VIEW` landed on the mock redirect `http://127.0.0.1:53682/risutanium-oauth?code=...&state=...`, which nothing listens on, so both browsers show an error page. In Samsung Internet 29.0.1.12 (default browser) the collapsed bar shows only `127.0.0.1`; tapping the bar shows the full address and a copy icon, the pasted text read `http://127.0.0.1:53682/risutanium-oauth?code=SYNTH-CODE-a1B2c3_D4e5~f6.g7&state=ST-a1B2c3_D4e5~f6.g7`, every character matching including `_`, `~`, `.`, `-`. Chrome (`com.android.chrome`, installed but not the default) differs in detail: the collapsed bar showed `127.0.0.1:53682/risutani...` (host and port), the error was `ERR_CONNECTION_REFUSED`, the copy came from a suggestion-row icon, and the paste went into the same omnibox rather than a new tab; the pasted text matched character for character. Chrome's tab cleanup was not confirmed (the clipboard still holds the synthetic URL). The paste was read visually from screenshot windows, not as a programmatic clipboard dump. Consequence: the manual copy-paste fallback is workable on the default browser; the user must tap the address bar first. Interim message sent to lane A at the verdict.

### Row 2: #1282 stage B relay
- **App path (PASS):** the app's own request path (tauri-plugin-http 2.8.0) reached `http://127.0.0.1:6271/v1` (adb reverse to the PC relay) with a cleartext loopback URL: POST `/v1/chat/completions`, status 200. No allow-list or manifest change was needed.
- **response_format (PASS with a valid schema):** with "Enable Schema" ON and a 146-char schema, both sends carried `response_format: {"type":"json_schema","name":"format","strict":true}`, status 200, UI replies exactly `{"verdict": "approve"}` and `{"verdict": "ask"}`; no error dialog.
- **Finding, not a relay problem:** "Enable Schema" ON with the "JSON Schema" textarea empty (its default) fails in the app with an `Error` dialog `Unexpected end of JSON input` (`JSON.parse` failure); no relay line appeared. Two sends reproduced it identically. Consequence for the judge: the relay row only works if a non-empty schema is set; the app gives no hint what is missing. Source: `requests.ts` line ~424 only guards the schema path (`jsonSchemaEnabled`); the `JSON.parse` is in `src/ts/process/templates/jsonSchema.ts` (`convertInterfaceToSchema`), reached through `getOpenAIJSONSchema`. That the parsed string is empty is an inference from the error text and the empty field (the interface-text detector was not checked); "no request left the app" is likewise inferred from no relay line.
- **Latency (soft, model-bound, not app cost):** schema OFF 87.5 s; schema ON 150.8 s and 63.2 s (relay `ms` = whole upstream generation from the model named `Qwen4-35B-A3B-Q4_K_M` behind the relay; `max_tokens` 800, `stream:false`). These measure the model, not the app.
- **WebView fetch (FAIL):** 20 judge1 bodies sent by page-level `fetch` to the same URL from origin `http://tauri.localhost`: 20/20 `TypeError: Failed to fetch` in 11–29 ms (median 16.5), nothing reached the relay; Chrome's own log reads `net::ERR_CLEARTEXT_NOT_PERMITTED`. Consequence: page `fetch` from the app origin to this cleartext URL is blocked, while the native (tauri-plugin-http) path worked. One origin and one URL were tested. Also observed: the relay saw an `authorization` header although the Key field was empty, and the run log held two unexplained `net::ERR_INTERNET_DISCONNECTED` lines before the probe.
- **RAM (KiB, `meminfo-snapshot.ps1`):** run2 app totalPss 182,689 → 208,170 → 197,353; WebView sandbox totalPss 157,717 → 236,172 → 235,858. run2b app 200,252 → 211,035 → 208,066; sandbox 234,196 → 239,614 → 240,546. All snapshots `complete:true`; the sandbox grew ~78 MB across settings, chat and send in run2.
- At the end of run 2b the app held the Custom API URL and model, Enable Schema OFF, JSON Schema text in the field; later runs (3a2, 3b, 3c) started from `pm clear`, so none of this remains (see end state).

### Row 3a: DV-S8-2 .rtb export with the target deleted mid-export
After the "Add chat images, video and audio" phase appeared, the exact target `local-20261208.rtb` was deleted by name. The app ended with title "Saving an .rtb backup", heading "Couldn't save the backup", body "Your data wasn't changed. The backup failed. The backup file is incomplete and could not be deleted by the app. Do not use it: delete it yourself, then run the backup again." and OK; no "Backup saved". An incomplete 6,514,924-byte file remained (the successful exports were 24,987,384 bytes). Verdict PASS against the requirement that a failed write is never reported as saved and names the leftover. Unexplained: `rm` returned exit 0 yet an incomplete file existed afterwards (the app may have kept writing); the mechanism was not investigated. Caveat: the deletion fired at the first poll that showed the assets phase string, which also still showed the earlier phase text. Two earlier attempts missed the trigger (poll regex) and saved normally; the picker default name `local-20261208.rtb` was used, not `cp1-fail.rtb`.

### Row 3b: R2 export 1 PSS
Profile: 500 synthetic characters (imported from `cp1-device500.bin`, device sha256 `8BFB3EE1…B3EB8B`; restore took about 1 min 50 s to 2 min). Export of that profile, "Save Backup Locally" (`.bin`), `local-20261208.bin` 44,618,417 bytes: YES to saved 22.8 s, Save-tap to saved 7.9 s. PSS over 22 samples (window 12:50:34.7–12:51:02): app max 300,156 KiB, sandbox max 426,260 KiB; idle before: app 212,215, sandbox 176,524. Sample spacing was 1 to 5 s, so the peak may be under-sampled; run B is the second export (page cache warm). Deviations: the first export run (44,618,353 bytes) has no PSS because the sampler died with its shell call; the second run was sampled with a hidden process. The file name was the picker default, not `cp1-export1.bin`.

### Row 3c: R5 chat open, N10000 (owed)
Fixture `c664-scene.bin` (2,579,269 bytes, device sha256 `D0527EF7…28BC`, equals the host hash), profile of 6 characters. Per run: force-stop, relaunch, 20 s idle, arm timer, tap the card; `.chattext table` min-count 5 (N10000) or 15 (N30, N600); 15 runs, no timeout, no void. **Only a1 and a2 (N10000) landed on Home at launch, so only they are a true cold open (n=2: 1959.7 and 1986.5 ms).** In every other run (a3-a5, b1-c5) the app restored the last chat at launch and was then navigated Home by hand before the tap, so those times are a chat open in an already-running app, not a cold open:

| Chat | deltaMs sorted | median | condition |
|---|---|---|---|
| N10000 cold (n=2) | 1959.7, 1986.5 | 1973 | Home at launch |
| N10000 after launch-restore (n=3) | 787.7, 793.1, 836.7 | 793.1 | chat restored, then Home |
| N30 (n=5) | 580.2, 587.5, 593.1, 597.8, 700.5 | 593.1 | after launch-restore |
| N600 (n=5) | 582.5, 593.9, 627.8, 659.4, 671.6 | 627.8 | after launch-restore |

Battery 32.4–33.2 °C, never above 34.0. Idle after import was 165 s instead of 180 s. Comparison with the earlier d5 cold values (N30 566/667/672, N600 622/567) is therefore not like for like. No bar judgement is made; the cold N10000 value of about 2.0 s is based on n=2.

### Row 3d: #372 TalkBack focus (INCONCLUSIVE)
20,002,683-byte synthetic PNG card, Korean UI, TalkBack on through tbdriver (settings read-back before and after: services `null`, enabled `0`). The pending card "캐릭터 가져오는 중" showed 취소 and "백그라운드에서 계속" for about 1.2 s in both reps (the whole import took 3–4 s for 19.1 MiB). The driver's accessibility-focus read was `null` at 97/97 and 96/96 samples, including outside the pending window; its input-focus read did report transitions (Button → TextView card heading → TextView result), and DOM activeElement was the heading H2 then the result H3, never 취소. Because the a11y-focus probe never returned a value, it cannot show where TalkBack focus was: no verdict on the row. A real-finger TalkBack spot check is the confirming step. Between reps the setup used a CDP click on the undo-import button (declared bypass); the 20 MB card needed a MediaStore scan.

### Row 4: #1524
- **A1 PASS:** Add Character sheet → "Import Character" → picker (PickActivity) → `pick --name cp1-card.png` matched first try; the sheet closed, "Importing characters" shown, then "Imported 1 item" with Undo/OK; Characters 500 → 501; OK opened the chat of "C322 Set Card 1" with first message "Hello.".
- **A2 PASS:** Back from the picker returned to the app with the Add Character sheet visible and usable (Cancel worked); count stayed 501; no alert.
- **B1 PASS:** V1→V2 switch (web confirm YES), editor showed one row "New Event"; Import → `cp1-triggers.json` → rows `New Event, cp1 trigger A, cp1 trigger B`; no alert.
- **B2 PASS:** Back from the picker left the editor with the same three rows and no alert.

## Rows not run or not complete

The brief (`dev-p1-1208.md`) lists these rows; the raw results contain no run of them. The reasons below are the orchestrator's: R1, R6, R7 and #205 use measurement rings that the normal release build lacks (`__risuImportPhases` is `undefined`); no measurement build was made in this batch; 25 h is a wall-time row. For DV-S13-1, S14a D5, S14b D10 and #274 clipboard, I did not schedule a run and have no recorded reason beyond that (TODO(evidence): the owing PR inventories name each row's preconditions).

| Row | Status |
|---|---|
| R1 boot 2 / 25 h | NOT RUN |
| R6 second arms | NOT RUN |
| R7 control + #205 | NOT RUN |
| DV-S13-1 | NOT RUN |
| S14a D5 | NOT RUN |
| S14b D10 | NOT RUN |
| #274 clipboard | NOT RUN |
| #372 slower import | NOT COMPLETE: only the 20 MB card (3–4 s import) was run; a slower import was not forced |
| DV-S8-2 re-run | done (row 3a) |

Run 3a2 also took two idle boots on the 500-character profile; only boot 2 was read (Home "Characters (500)"); boot 3's end screenshot was not read. That is not an R1 row.

## Incidents and guard notes

- No input landed in another app; no PICK-LOCK in the final runs. An earlier attempt (run 3a, superseded; orchestrator record, not in the raw file) hit a PICK-LOCK and was rerun as 3a2.
- A PowerShell `$r`/`$R` variable collision made two guard calls write their log to a wrong path (ENOENT before any adb call); nothing was created in the repository.
- The app was in Korean on Welcome after `pm clear` (browser default); English was selected through the UI in the runs that needed English.
- `forward --list` showed a foreign phone-2 entry (`2ac80128013f7ece tcp:6311`) in several runs; never touched.

## State left on the phone and lease

- Phone 1 end state: run 3c began with `pm clear`, so earlier profiles (500/501 characters, run 2 settings) are gone. It now shows an empty Home in Korean with one trashed synthetic card ("C322 Medium Card"), onboarding skipped. Run order by evidence: 3a2 (500 characters), 4 (501), 3b (pm clear, 6-character profile), 3c (pm clear again). Nothing was hand-edited or repaired.
- **Lease: phone 1 was released, but with `needsReset: true`.** `workflow-device-reset.mjs end` stopped with "no start baseline for this request and phone in the run folder" (my end run folder lacked the start census, which I wrote into a different run folder `run1`), so the lease was released without `--clean`. The next holder owes a reset (`workflow-device-reset.mjs start`). `lease-status` after release: phone 1 not busy, no holder. The android-build lease was released after the build. No lease is held by this session.
- Cleanup: renew loop stopped (`stop-renew`); relay and mock-AS processes stopped; all `cp1-*` fixtures removed by exact name; reverse list empty; own forwards removed.
