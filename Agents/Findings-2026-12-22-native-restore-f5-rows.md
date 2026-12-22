# Findings 2026-12-22: native `.rtb` restore F5 device rows (#2507; F1 #2525, F2 #2529, F3 #2558, F4 #2594)

Ticket session `claude/nativerestore5`. Raw per-run result files are in `Agents/stages/nativerestore5/` (`R1`, `R2a`, `R2b`, `R3`, `R4`, `R5`, `R6`, `D12`); screenshots, logcat dumps, samplers and the CDP collectors stay in scratch `%TEMP%\risu-b715\nr5\run*` and `\desk`. Verdicts are mine, taken from the runners' result files and the log lines they quote. A runner's handback is not evidence. Runners cannot hear; no audible row was in this set.

## Build identity and limits (read first)

- Source for both phone APKs: `origin/main` `8fe47ab8f9d5f114056109bde378ba76c1cdf7c9` (contains F1 to F4), a detached scratch tree, clean (`git diff --ignore-cr-at-eol` empty; the build only changed line endings in `AndroidManifest.xml` and `gradlew`). No sweep patch, no mock CA: the restore rows need no network.
- **Release `.measure` APK** (`build-apk.ps1 -Kind release -Measure -MeasureFeature`, then `sign-install.ps1 -SignOnly`, persistent test key): signed sha256 `4DC845FE23E70AA7CDCB6434822BA8B6382C6C62DBEE14B60F5C1DEB0BC9DBB5`. Minified release JS, no CDP, no console. Runs R1, R2a, R2b.
- **Debug APK**: sha256 `0E65413AD38B6F3C47C68FE968F22CBA5C1405A1F5F7EEFC7B3A87236014B7A9` (CDP, `run-as`). Runs R3, R4, R6.
- **Scratch P8 debug APK**: the same source plus a two-line patch (`Agents/stages/nativerestore5/scratch-p8.diff`): `BUSY_TOKEN_MAX_AGE_MS` 2 h to 3 min, `NATIVE_IMPORT_LOCK_TIMEOUT_MS` 1 h to 90 s. sha256 `962113ABFCC75DE602E2A76BC98AD51FB47B32B1936FB024EF4DBCB89450590C`. Run R5 only.
- Desktop exe (D12): release `risuai.exe` from the same commit, sha256 `700F1984882644E4066F5C51CCCAB01EF4C2C0F81FB836659A5AC0018628F4EE`, built by the PC agent (`pnpm tauribuild` plus `cargo build --release --features custom-protocol`, heavy slot B).
- Build lease: the `android-build` lease was held for the first two builds (request `nr5-build`); for the P8 build my second `lease-acquire` call did not return a grant (its output was not read) and I built under heavy slot A with no other lease holder present. No contention occurred; recorded as an incident.
- Phone 1 (`29f3cde9193f7ece`) ran every phone row, one `device-tester` subagent per run, Android 10, leased through workflow-control (request `nr5-p1`, ended with the reset helper after R2b: baseline equal, released). Phone 2 was leased and released unused: only phone 1 has a My Files guard route, and the native route needs a content link (share-in). A phone-2 forward (`tcp:6310`) that none of my runs created showed in `forward --list` and was left alone. Fold 7 and Tab S9 untouched. Wi-Fi off (`net-status` off/no/no) at the start and end of every run; no Wi-Fi window.
- Signer switches (MC-3874): the maintainer approved, through AskUserQuestion, `uninstall io.github.yor42.risutanium` on phone 1 for the signer mismatch (the classifier had denied the first attempt). It ran twice (sweep-3 release to the debug APK in R3, debug back to release in R2b), synthetic data only.
- The helper `start` exits 3 once after an uninstall (baseline taken without the app); the second `start` passes. Not a defect of the phone; a runner-order note for the next brief.
- Fixtures (synthetic, fixed seeds): plain `long.rtb` (2,089,491,008 B, 200,000 stored assets, sha256 `9CEEC44D...68DF`) and `pilot.rtb` from sweep 3; new sealed twins made by `Agents/Tools/save-gen/sealRtbFixture.harness.ts` (this PR): `long-sealed.rtb` 2,089,523,064 B sha256 `6B62E88C...683A`, `pilot-sealed.rtb` 313,447,531 B; v1 envelope, default parameters (128 MiB, 3 passes, 1 MiB chunks), password `nr5-synthetic-password-2507`, payload keys recorded in the sidecar needles files (synthetic).

## Verdict table

| Row | Source | Verdict | Evidence |
|---|---|---|---|
| P1 hidden over 70 s, plain, F build | #2507 | **PASS** | R1: HOME 10:41:30, back 10:43:53 (143 s hidden); in-app 182.9 to 1153.1 MiB, 6.57 MiB/s inside the window; shade 14 % to 56 % |
| P2 screen off over 60 s, plain | #2507 | **PASS** | R1: `KEYCODE_SLEEP` 10:42:17, `mWakefulness=Dozing` with `nativeImport` held at 10:43:34, wake 10:43:35 (77.9 s off); 25 % to 56 % across it |
| P1 and P2 on a SEALED restore | #2506 hand-off owed row | **PASS** | R2b: hidden 170.1 s (counter 105.7 to 1227.7 MiB, 6.45 MiB/s), `KEYCODE_SLEEP` 12:51:52, Dozing with the lock held, off 79.3 s, percent 13 to 49 across it, library showed the restored character |
| F2-1 `Restore line shown` once and `ended` once | #2504 pending claim | **PASS** | R1 (309.4 s), R2b (321.8 s), R5 (306.0 s), R6 (330.1 s, one `shown` across a reload), R4 rerun (169.1 s): one each |
| F2-2 wake lock `risutanium:nativeImport` held during the copy, gone after | #2504 | **PASS** | R1, R2b, R5, R6: held in every sample from the first to the last during the copy; `NONE` after the end; R4: 0 lines right after the kill |
| F2-3 percent rises, no `progress unavailable` | #2504 | **PASS** | R1 14, 25, 56 %; R2b 13 to 49 %; R5 10 to 98 % in 19 samples; `progress unavailable` count 0 in R1 and R2b full logcat |
| Sealed key and password not in logcat or `dumpsys notification` | #2506 hand-off | **PASS (scope below)** | R2b release, long: logcat 10,656 lines and notification dump at 49 %: 0 hits each for key hex (lower, upper), base64, base64url, first 16 hex, password. R3 leg B debug, pilot: 0 hits in logcat and in notification dumps mid-copy and after. R3 leg A debug, long: I searched the saved 1.6 MB logcat on the host: 0 for all six needles of `long-needles.json`. Scope: logcat and `dumpsys notification` only. The CDP console collector recorded 0 console messages in every debug run, so "no key in the console" is not shown by it |
| MiB/s sealed against plain | #2506 hand-off | **recorded** | Release: plain 6.31 MiB/s (R1, 1953.0 MiB / 309.4 s), sealed 6.07 MiB/s (R2b, 321.8 s): sealed about 4 % slower, one run each. Debug: sealed 4.5 MiB/s (R3 leg A, 428 s), plain 5.9 MiB/s (R6, R4 rerun). The two release runs had their thermal gates met (plain CPU 30.6 C, sealed 33.8 C at the start), so a small thermal gap is possible. Tiny stored files dominate, so these are per-file-cost rates, not decrypt limits |
| RSS during the copy | #2506 hand-off | **PARTIAL** | R2b sealed (release): `VmRSS` 257,748 / 289,698 / 370,404 KB min / median / max, `VmHWM` 388,800 KB, `TOTAL` Pss 200,327 / 224,318 / 301,080 KB; native heap Pss 53.9 / 68.6 / 101.6 MB. R1 plain: native heap Pss 30.9 / 43.5 / 75.5 MB only. Plain RSS and `TOTAL` Pss were not captured (this Android build prints no `TOTAL PSS` or `TOTAL RSS` summary lines and R1's filter dropped the `TOTAL` row). The sealed native heap runs about 25 MB above plain at the median, in line with the 8-chunk cache of 1 MiB chunks |
| D9 reload mid native copy (reattach card) | #2505 | **PASS** | R6 debug, plain long: `Page.reload` at 704.1 MiB (12:09:10.9); the card read "Finishing an interrupted restore" 10 s later (counter 762 MiB), no Cancel or Stop button, no question; the counter kept rising unattended at 5.8 to 5.9 MiB/s, lock held to the end (12:12:47); the page then showed "The backup restore was interrupted. Restore the same backup file again to finish." over the empty library (= `nativeImportReattachDone`, PLAN Q9 of #2505). 200,000 assets on disk, 0 temp files. The copy survives a reload and the commit does not: the user must pick the file again |
| P7 kill and rerun | #2507, input to #2595 | **recorded, PASS as a rerun check** | R4, see "P7 in numbers" below |
| Restore past 2 h, real | #2507 | **OWED** | not practical, see "Past 2 h" below |
| Restore past 2 h, caps shortened (P8) | SIZING section 6 | **PASS (simulated)** | R5, see "Past 2 h" below |
| F3-a native route taken (driver line, no `put_assets_batch_b64`) | #2505 D6a | **INCONCLUSIVE** | `__TAURI_INTERNALS__.invoke`, `.ipc` and `.postMessage` are non-writable and non-configurable, so no command-name wrapper could be installed in R3, R4 or R6; a `window.fetch` wrapper and the Network domain only saw the plugin channel; logcat names plugin commands only. Absence of `put_assets_batch_b64` is not observable. The native signals (restore line, `nativeImport` lock, native byte counter in MiB, sealed restore with the key never leaving) all show a native copy ran |
| F3 Settings-picker route (D6a proper) | #2505 D6a | **OWED** | not retried: the app's picker opens on DocumentsUI Recent and never lists a pushed file (sweep 3 `D1`, `D2`); the pre-seed does not move the app's own picker (a different calling package); no allowed guard route reaches a file below the storage root (MC-14262). Every native row here ran from a Share-in content link (the route sweep 3 used) |
| F3 desktop real-IPC row (D12) | #2505 | **PASS with caveats** | D12: Windows release exe, synthetic profile, CDP only. `.rtb` (plain), sealed `.rtb` and `.bin` restores each started and finished; the two status commands answered `{"state":"none"}` to 8 of 8 direct probes and the page's own calls were followed by a normal restore, no console error, no exception, no `progress unavailable`; library showed the restored data each time. Caveats: the cold `.rtb` copy's command counts were not captured (first wrapper recorded nothing), the sealed leg and the pass-2 legs were warm (assets already present), the `.bin` leg used the `native_import_*` commands on desktop (a different, existing feature; recorded, not a defect), and the recorder reloaded the page once per session |
| Refused unseal logs only the code | #2506 hand-off | **OWED** | no fault injection route on a device build: a refusal needs a header mismatch or a forced panic, which only the Rust test knobs reach |
| Sealed 2 GB restore when every asset is already present | observation | recorded | R2a: after the older-backup YES the card sat on "Check contents" for about 16 s, then the page reloaded and the library came back unchanged, with no `Restore line shown`. The phone already held all 200,000 assets of the same content from R1, so the plan had nothing to copy and the restore finished by itself. R6's setup and R3 leg C (two attempts) saw the same. It is not a failure; it does mean a user who restores the same backup twice sees no copy phase and no completion text |

## P7 in numbers (kill, then rerun; `R4`)

Debug build, plain `long.rtb`, share-in route, app data cleared first (0 assets).

| Moment | What the phone showed |
|---|---|
| Copy running | `Restore line shown` 11:46:13; counter 905.8 / 1953.0 MiB at 11:48:52 (about 5.7 MiB/s) |
| Census B, 7 s before the kill | 94,188 asset files in `assets/`, 1 `risu-write-*.tmp` |
| Kill | `am force-stop` 11:48:59.9; `nativeImport` lock gone at once; no `Restore line ended` |
| Census C, 32 s after | 97,215 entries (64-hex names), 4 `risu-write-*.tmp` (4 to 5 KB) |
| First screen after relaunch (11:49:53) | the empty profile's library ("Your first story starts here"); no notice, no card, no onboarding; no sign a restore was interrupted |
| Census D, 61 s after launch | 97,211 entries, 0 temp files (the startup sweep removed the 4 temp files and kept the young assets) |
| Rerun (same share-in) | the confirms repeat; the large-file confirm now reads **102,789 files** and about 1.7 GB (first run 200,000 files, about 2.8 GB): the plan skipped the 97,211 present assets; the counter started at 0 of **1003.7 MiB**; `Restore line shown` 11:52:56 to `ended` 11:55:45 = 169.1 s (5.94 MiB/s); lock held, `Instance gone` 11:55:52 |
| End | 200,000 asset files, 0 temp files; library shows "Small 0", 2 chats; 97,211 first-run names all present, none missing |

What this says for E1 (#2595): after a kill there is no trace in the app (no marker, no notice), the orphan assets stay (they survive the sweep while young, 24 h), the re-offered file re-plans by diff and copies only what is missing, and a rerun costs the verify and plan pass plus the remaining copy: here 197 s from the final YES to the end against about 300 s for the whole file. The reload case (R6) differs: the copy finishes natively with no kill, then asks for the file again.

## Past 2 h

A real restore past 2 hours was not run. The copy phase on this phone ran 5 to 5.5 minutes for 1953 MiB of 200,000 small stored assets (about 6 MiB/s) and at about 42 MiB/s for large files (F0). Two hours would take about 47 GB of 4 to 16 KiB assets (about 4.8 million entries, ten times the 450k real library, plus a verify pass and a page-side plan over that many names) or about 300 GB of large files, against about 100 GB free on the phone. It would also hold a phone for hours. What was done instead: P8 with the caps shortened (R5, source plus `scratch-p8.diff`).

R5: the page's busy-token cap was 3 minutes and the native wake lock's own timeout 90 seconds; the 306 s copy was run with the app in front for the first 58 s and hidden after, screen on. Results: `Restore line shown` 12:31:45, `ended` 12:36:51 (one each); the `nativeImport` lock was held in every one of 74 samples from 12:31:50 to 12:36:50, so well past both the 90 s lock timeout and the 3 min busy-token mark; `dumpsys activity services` at minute 4 showed `KeepAliveService isForeground=true`; the shade card stayed and rose from 10 % to 98 % in 19 readings spaced about 15 s with no change of rate across either cap; no limit notice anywhere; the copy finished and the library showed the restored character. Limits of this evidence: `ACQ` in `dumpsys power` counts from the first acquire, so the run cannot show the renewals themselves, only that the lock outlived its shortened timeout; the busy-token cap is a page constant and the native restore line does not depend on it, which this run confirms for the notification but does not isolate. The API 35 `dataSync` six-hour cap cannot be exercised on Android 10 (no Android 15 phone).

## Observations and disclosures

- The classifier denied the first uninstall; the maintainer approved it; it then ran twice with exit 0 (see above). Later calls were never denied.
- R1 and R2a: the helper `start` does not `pm clear` when the census is equal, so runs after a restore start with the earlier restore's data. R2a started that way and showed the already-present-assets path above; R2b was redone from an uninstall. R4, R5 and R6 cleared the app first and checked `assets/` empty.
- The old R1 helper-first-start (before the uninstall) and R3's first helper start stopped with exit 3 after the uninstall; a second `start` passed in both cases.
- R2b: the runner's guard log (`adb-commands.log`) holds the synthetic password because the row typed it with `input text`; it is not logcat.
- R3: an invoke wrapper cannot be installed on this WebView (non-writable internals); a later brief that needs command names should read the Rust side or add a debug-only trace instead.
- The large-backup confirm's estimate ("about 15 minutes") against the measured 5 to 7 minutes on this phone (and about 3 minutes for the 1003.7 MiB rerun) is the same three-fold gap sweep 3 recorded.
- Fixtures were removed from the phone at the end of every run (`-AllowLarge` is needed for `-Remove`; two runs forgot it once and corrected).
- Phone 1 ends with the signed release `.measure` APK (R2b) and the synthetic library that restore left in it (one character "Small 0"); I ran no `pm clear` after R2b. The end helper reported `baseline equal`, `needsReset false`, released.

## Issues filed

None. Nothing in these runs showed an application defect: the stops in R2a, R3 leg C and R6's end state are the designed "assets already present" and "interrupted restore, pick the file again" paths. Open earlier: #2573 (open from My Files by tap).

## Still owed (for #2507)

- F3 Settings-picker route (no allowed guard route to a file under a folder).
- A real restore past 2 h (impractical; simulated by R5) and the Android 15 `dataSync` cap.
- F3-a driver proof (command names unobservable on this WebView).
- Refused-unseal log row (needs a fault route).
- Plain-restore RSS and `TOTAL` Pss for a like-for-like RSS comparison.
- D12's cold `.rtb` command counts.
