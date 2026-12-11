# Desktop smoke and .bin/.rtb compatibility rows on the PC (#1833, readiness T4), 2026-12-11

Observations plus verdicts for the PC-runnable rows of #1833 (Agents/Findings-2026-12-11-0.1.0-readiness.md section 6 and T4; Agents/Roadmap-0.1.0.md). Docs only: no application code changed. Raw evidence (screenshots, command-line read-backs, verifier JSON, process ids) stays in scratch under `%TEMP%\risu-1833\` and is not committed. Verdict words: PASS, FAIL, INCONCLUSIVE, NOT RUN. A verdict is mine (the ticket session's); the runner subagents recorded observations only.

## What was run, on what

| Item | Detail |
|---|---|
| Code | `origin/main` `3f75f10c8`, worktree `claude/1833`, clean at build. |
| Desktop exe | `risuai.exe`, Tauri 2 release exe built from that commit: `pnpm tauribuild` (vite, 33 s) then `cargo build --release --features custom-protocol` in `src-tauri` with an own scratch `CARGO_TARGET_DIR` (6 min 49 s total, heavy-job slot B, 27 GB RAM free at start). No MEASURE flag. SHA-256 `EC0FB3890B41F222EDD827A3097E1D1EB777A61A185F13B74194CCA77C1E1F71`, 82,552,832 bytes. |
| Web build | production `dist` of the same commit served by `server/node/server.cjs` on 127.0.0.1:6011 (scratch cwd, empty `save`), own Chrome through `launch-chrome.mjs` (CDP 9470). `dist/index.html` SHA-256 `D69C95E4BC8AB3F8A1FBD1DA119E8E8F8033C7BF356243632E0708218B2AFC09`. This is a production `dist` run, not the dev server. |
| Installer | CI artifact of `desktop-test-build.yml` run 47989209080 (2026-12-08, commit `0207d4150`, an OLDER commit than main; unsigned; updater artifacts off): `RisuTanium_0.1.0_x64-setup.exe` SHA-256 `305C2BE97D61AB4CAD878F21ACA8E087B5A304CBE99080022A2B1492D3FEFD42`, 60,177,588 bytes. The Linux artifact of the same run (deb, rpm, AppImage) was only opened as archives (below). |
| Fixtures | Synthetic only: `synth-bin-gen.mjs --seed 1337 --scale small --assets 20 --asset-bytes 1024-4096` (68,304,543 bytes, SHA-256 `8AA4EE70FEB3D48F71D75ADF9FD3B3BC6D6D8DBB5C36854B97B88D9450F39E7C`; 52 characters, 92 chats, 8 modules, 299 assets) plus its manifest. |
| Machine | Windows 11 (build 26300), the maintainer's PC, WebView2; best-case hardware, so no performance claim. x64 only. |
| Profile | The declared synthetic-only desktop sandbox (`%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.risutanium`, both created 2026-11-16; top-level names read, nothing unexpected, nothing outside the synthetic fixtures imported; names identical before and after every desktop run). |
| Containment | Desktop exe launched by Node `child_process.spawn` (`shell:false`) with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` = CDP port 9742 on loopback, `--host-resolver-rules="MAP * ~NOTFOUND,EXCLUDE localhost,..."`, `--proxy-server=http://127.0.0.1:9`; the msedgewebview2 command line was read back before the first step in each run (raw text saved in scratch). Chrome rows used the launcher's resolver rules and proxy belt; the proxy refused 287 outside-host requests and forwarded none (the app's own start-up fetches to `openrouter.ai` and `raw.githubusercontent.com`, plus Chrome's own Google hosts; expected under the block). |
| OS input | Maintainer said "I'm away: run now" through AskUserQuestion for this run (MC-10790). OS-level input was used only for the app's own native Open and Save dialogs, through Win32 window messages by class and control id, never a UIA tree dump, never a folder listing. The page itself was driven only through CDP. The web rows used no OS input. |

## Verdicts

| Row | Verdict | One line |
|---|---|---|
| D1 desktop exe launch smoke | PASS | Starts on WebView2, page `http://tauri.localhost/`, title `RisuTanium`, Tauri bridge present, home screen shows, no uncaught exception. |
| D1b persistence across relaunch | PASS | Same character count and version string after stop and relaunch. |
| D1c update check under no network | PASS | Silent for 30 s: no dialog or toast (the check is blocked, errors swallowed by design). |
| D2 `.bin` restore (upstream shape) on the desktop exe, native Open | PASS | Fixture restored; 50 characters shown afterwards. |
| D3 `.bin` export on the desktop exe, native Save, with omission warnings | PASS (finding F1) | Prompts name what the `.bin` leaves out before the dialog; file written; no character, chat or module lost; 2,042 extra assets, see F1. |
| D4 `.rtb` export on the desktop exe (**DV-S8-1**) | PASS | Prompt, native Save, progress card, "Backup saved" modal; 68,218,963-byte file. Original row wording unavailable (note below). |
| D5 cancel the native Save dialog (**DV-S9-3**) | INCONCLUSIVE | `.rtb` cancel: no file, no notice, no toast; the web row DV-S9-2 expects a "backup cancelled" notice; whether silence is intended on the desktop was not established. `.bin` cancel: NOT RUN (no native dialog appeared in about 10 min). |
| D6 `.rtb` restore on the desktop exe, then `.bin` export | PASS | Restored; 50 characters; the next `.bin` export is tree-identical to the earlier one (`synth-bin-verify` exit 0, 0 differences). |
| W1 upstream `.bin` to fork to `.bin` (web) | PASS (finding F2) | 299 of 299 assets, 52 characters, 92 chats, 8 modules, all matched; the only differences are additive (F2). |
| W2 fork `.bin` into a fresh fork profile (web) | PASS | A-versus-B tree diff 0 with `--forbid-added-root-keys`. |
| W3 `.rtb` round trip (web) | PASS (caveat F3) | Everything matched except preset ids minted independently per profile; id stability through `.rtb` itself not isolated. |
| W4 second restore into a populated profile, answer NO (web) | PASS | Declined at the replace prompt; save folder file set (1,042 files, names and sizes) identical before and after. |
| I1 to I4 unsigned NSIS installer: silent install, smoke, uninstall (older commit `0207d4150`) | PASS (finding F4) | Install and uninstall both exit 0; per-user install; app starts and shows the profile's data; sandbox data untouched. |
| Upstream to fork "must always work" | PASS for the tested shape | The upstream-shaped synthetic `.bin` restores with nothing lost on both the web page and the desktop exe. One fixture, one seed; not a sweep of real community files. |
| AppImage MIME question | PROPOSAL (below) | Written decision proposal; needs the maintainer. |
| Linux deb, rpm, AppImage runtime; Linux arm64; macOS x64 and arm64; Windows arm64 | NOT RUN | No such hardware here; owed list below. |

## What each row showed

### D1 to D3, the desktop exe (OBSERVED)

- First launch: page target on port 9742 after 581 ms; `document.title` `RisuTanium`; window 2560 x 1369; `typeof window.__TAURI_INTERNALS__` is `object`; the home screen footer reads `Version 0.1.0-up2026.10.295`; "3 characters" at first (the sandbox's earlier content). Console: two `net::ERR_PROXY_CONNECTION_FAILED` loads (the blocked start-up fetches); no `Runtime.exceptionThrown`. Thirty seconds idle: no dialog or toast.
- Stop and relaunch (pid replaced): same URL, title, size, bridge, "3 characters", version string.
- Restore: Settings, Backup & Files, "Load Backup Locally", two confirms ("Load this backup? All current data will be lost." and "Are you sure? ..."), then the native Open dialog (class `#32770`, owned by the app), the file name typed with a window message. About 20 s later the archive-characters info dialog (verbatim in the scratch report); OK; home screen "50 characters", Trash 2.
- Export: five confirms in order: "Save a backup?"; one task preset kept on the device only; two utility workspaces kept on the device and in `.rtb` only; usage statistics and entered model prices left out; saved Utility and Hybrid conversations left out. Each names what the file lacks and says declining creates no file, which is the "name what it leaves out before export starts" rule of MC-223. The native Save dialog appeared after roughly six minutes of waiting (see F5), the file was written within 25 s: 448,073,110 bytes, SHA-256 `5722851FC6868486E891B6F30472E689875D711762B89CD27A7DAD9D080ACED1`.
- `synth-bin-verify` (manifest mode and A-versus-B against the fixture): exit 1 in both, because of 242 default root keys the app adds, the two `botPresets[i].slot` fields (F2) and 2,042 assets the fixture does not hold (F1). Characters 52 of 52, chats 92 of 92, modules 8 of 8 and the 299 fixture assets all matched; missing 0 in every kind.

### D4 to D6 (OBSERVED)

- D4: prompt "Save a RisuTanium backup (.rtb)? Only RisuTanium can restore it. To move your data to upstream RisuAI, use "Save Backup Locally" instead."; native Save; a progress card ("Saving an .rtb backup", assets counted up to 299, "This step can't be stopped midway"), then "Backup saved / Backup saved to the location you chose." File 68,218,963 bytes, SHA-256 `E15489B06E6FD12C9A4EFB6592CB7AE4B67384E3919AE8B0ADBD4B4375531B63`.
- D5: same prompt, Cancel (control id 2) in the native dialog: two seconds and seven seconds later the page showed only the Backup & Files list, no notice, toast or modal; the intended target path did not exist. The `.bin` cancel leg: the five prompts were answered, then no native dialog showed up within about 10 min of polling, same process; NOT RUN.
- D6: 50 characters before; both confirms; native Open with the D4 file. Within 30 s the app relaunched itself (new pid, parent gone; this is the restore's reload, expected but not traced); afterwards 50 characters, Trash 2, same version string. No restore-hold, "saved later than this backup" or restart dialog was caught (a fixed 30 s wait, no polling), so those prompts are neither confirmed nor denied here. A `.bin` export followed (448,073,342 bytes); `synth-bin-verify --bin-a <D3 export> --bin-b <D6 export>` exit 0, ok true, 0 differences, 2,341 of 2,341 assets and 278 of 278 parts.

### W1 to W4, the web build (OBSERVED)

- W1: restore of the fixture showed 50 characters; the app's `.bin` export (a browser download here, not a server route) is 72,420,131 bytes. Manifest verify: exit 1, one changed part (`botPresets`), 242 added root keys (configuration defaults the app fills; the verifier's own header lists this as expected); the tree diff of the original fixture against the export has exactly two entries, `$.botPresets[0].slot` and `$.botPresets[1].slot`, both "extra".
- W2: fresh save, the W1 export restored, exported again: A versus B with `--forbid-added-root-keys` exit 0, 0 differences; manifest mode exit 1 with the same single `botPresets` part. The fork's own `.bin` is stable across a round trip.
- W3: the fixture restored, "Save RisuTanium Backup (.rtb)" (68,216,443 bytes), fresh save, restored the `.rtb`, exported a `.bin`: assets 299, characters 52, chats 92, modules 8 matched; A-versus-B against the W1 export showed one difference, `hypaV3Presets[0].id`. The fixture has no `hypaV3Presets`, so the app mints a default preset with a random id in each profile that loads it (`database.svelte.ts`, `data.hypaV3Presets ??= [createHypaV3Preset(...)]`); W1 and W3 are different profiles, so a different id is expected. The runner did not export a `.bin` from the profile that wrote the `.rtb`, so whether the `.rtb` itself keeps the id was not isolated (F3).
- W4: prompt "Load this backup? All current data will be lost." answered NO: no file chooser opened and the 1,042-file set was unchanged.

### I1 to I4, the unsigned installer (OBSERVED)

- Install `RisuTanium_0.1.0_x64-setup.exe /S` (spawned `shell:false`): exit 0, 5.3 s, no window, no UAC prompt, no download request. Per-user: `%LOCALAPPDATA%\RisuTanium` holds `RisuTanium.exe` (78,769,664 bytes) and `uninstall.exe`; Uninstall key `DisplayName` RisuTanium, `DisplayVersion` 0.1.0, `Publisher` github; one Start Menu shortcut (`Programs\RisuTanium.lnk`); the installed exe's SHA-256 `095EE389F772231560987FEC1032DA3B0BFB45D84C289913B12DF7F569A5E933` (a different commit from the exe above, so different bytes).
- Installed app started under the same containment: `http://tauri.localhost/`, title, bridge, `Version 0.1.0-up2026.10.295`, "50 Character" on the home screen (the sandbox's content), no dialog in 30 s, the same two blocked start-up fetches.
- Uninstall `uninstall.exe /S`: exit 0 in 0.66 s; after 3 s the Uninstall key, the install folder, the exe and the shortcut were gone. The sandbox profile's top-level names were identical before, after install and after uninstall.
- File associations: the PC already carried `.risum`, `.risup` and `.charx` keys (each default equal to its extension and a `*_backup` value; not RisuTanium's, left unchanged by the install and the uninstall). `.byaf` did not exist: the install created it (default `byaf`), and the uninstall left the key with an empty default (F4).

### Static look at the Linux artifacts (not run)

Archive listings of the same CI run: the `.deb` contains `/usr/share/mime/packages/risutanium.xml` and a `.desktop` whose `MimeType=` lists the four `application/x-risutanium-*` types, `image/png`, `image/jpeg`, `application/json` and the two `x-scheme-handler` entries; the AppImage root `.desktop` carries the identical `MimeType=` line but the extracted image contains no `mime` path at all (no `risutanium.xml`). This confirms in the shipped artifact what `tauri.linux.conf.json:3-6` says (the XML is bundled for deb and rpm only). It is archive inspection of one older CI artifact, not a runtime check.

## Findings

- **F1: a restore does not clear the profile's old assets, and an export includes them.** The `.bin` the desktop exe wrote holds 2,341 assets where the fixture has 299; the 2,042 extra were already in the sandbox profile's `assets` folder from earlier runs and are not referenced by the restored data. The same shape was seen on 2026-11-28 ("assets kept, none collected", `Agents/Findings-2026-11-28-pc-realapp-away.md`). Cause not traced here: if it is the held-asset policy it is by design, but a backup then carries files from before the restore, which is worth one maintainer look (size, and what the "All current data will be lost" prompt promises). Candidate follow-up, not filed (the sandbox profile is not a real library; a real library has no leftover from a previous profile unless it restores over one).
- **F2: the fork adds fields on export.** `botPresets[i].slot` and 242 root-level configuration defaults appear in a fork-exported `.bin` that the upstream-shaped fixture lacked. Nothing is lost; the additive keys are what `setDatabase` fills. Whether upstream's reader tolerates the `slot` key was NOT tested here (no upstream build run). Marked as an open compatibility check, not a failure.
- **F3: preset id stability through `.rtb`.** See W3: not isolated.
- **F4: uninstall leaves a `.byaf` registry key with an empty default.** Minor residue under `HKCU\Software\Classes`; the other three keys were not touched. Observed on the older commit's installer only.
- **F5: long waits before a native dialog.** On the desktop exe, the `.bin` export took about six minutes from the last confirm to the native Save dialog (the app process was replaced by a relaunched one in between, cause not traced), and in a second run the `.bin` cancel leg waited 10 minutes with no dialog. With a 448 MB file and 2,341 assets the preparation may be the cause; the app showed only the Settings list during the wait (no progress card was seen for the `.bin` path, while the `.rtb` path showed one). Not measured further; the machine is best-case hardware.
- **F6: stray synthetic file in the maintainer's Downloads.** The first web export landed in Chrome's default download folder instead of the run's scratch folder because the download setting lapsed with its CDP session. An exact-path check (no folder listing) finds `Downloads\local-20261211.bin`, 72,420,127 bytes, a synthetic export from this run. Not deleted by the session; asked of the maintainer in the PR (destructive cleanup is ask-first).

## Deviations (disclosed)

- Web runner: first instruction told it to stop on any outside-host attempt; the app's own start-up fetches (expected, blocked) tripped that, so the run stopped after W1's restore and was resumed with an orchestrator ruling that blocked first-run fetches are recorded, not a stop (MC-10791). Some early JavaScript clicks lacked user activation and left the file chooser stuck; real CDP mouse events fixed it. The first W1 export went to the default download folder (F6). A "dlhold" helper that holds the download setting was started with `Start-Process` (a rule slip the runner disclosed; what it launched was not checked by me, Chrome itself was started only through the launcher).
- Desktop runner: three stray CDP clicks at coordinates with no visible effect; two script slips that left a native dialog untouched until a rerun; the app relaunched itself twice (once at an unexplained moment during export, once after a restore); the D5 `.bin` cancel leg and part of the time budget were lost to dialog waits.
- Row wording: the original texts of DV-S8-1 and DV-S9-3 (`device-rows-s8-s9.md`) are not in the repository (searched all of `Agents/` including `mc`, `Archive`, `Handoffs`, `Lanes`). The inventory (`Agents/Findings-2026-12-07-phone-import-349-inventory.md`) calls them Tauri native-dialog `.rtb` rows and says S9's button text is gone. D4 and D5 are my reading of them (export, and the cancel branch); the maintainer or lane A may judge the mapping.
- One unmapped item: the older web row DV-S9-2 (PASS 2026-11-21) is not re-run.

## AppImage MIME decision proposal

**Question.** The Linux deb and rpm register the card and module file types (verified 2026-11-21, #215, closed); the AppImage ships the `.desktop` file with the custom `MimeType=` values but no MIME XML, so a file manager has nothing that maps `*.risum`, `*.risup`, `*.charx`, `*.byaf` to those types. Already decided: MC-2197 recorded Linux file-manager registration of these extensions as a limit and filed CHORE-832 (low priority, unscheduled), before the AppImage detail above was written down.

**Options.**
1. **Keep it a documented limit for 0.1.0 (recommended).** Say in the release notes and the wiki that the AppImage does not register file types and that deb or rpm does; double-click association is a convenience, and in-app import works from the file picker everywhere. No code, no config change, no new surface. Cost: AppImage users open files from inside the app.
2. **Bundle the XML inside the AppImage only.** Add the file to the AppImage's `files` in `tauri.linux.conf.json`. This changes nothing by itself, because a desktop-integration tool (appimaged, AppImageLauncher) would have to install it; weak benefit.
3. **First-run self-registration when running as an AppImage** (`$APPIMAGE` set): offer to write the XML to `~/.local/share/mime/packages` and run `update-mime-database` and `xdg-mime default`. Works on its own, but it is new code that writes outside the app's data folder on a user's Linux home, so it needs its own design, a consent prompt and a Linux test machine; none is available here.

**Recommendation.** Option 1 for 0.1.0, with one sentence in the release body (and a line in `release-desktop.yml`'s release text that already lists the Linux formats), and leave option 3 on CHORE-832 for after 0.1.0. This is the maintainer's product call; nothing was changed.

## Owed: desktop rows that need hardware this machine lacks

| Row | Needs | Why owed |
|---|---|---|
| Linux x64 `.deb` and `.rpm` install, first run, uninstall, MIME registration re-check on the current commit | Linux x64 (Debian/Ubuntu and Fedora/RHEL family) | Static listing only here; the 2026-11-21 MIME verification predates the current config. |
| Linux x64 AppImage first run, no-FUSE behaviour, `xdg-mime` state | Linux x64 | Needed to confirm option 1 above and that the AppImage runs at all. |
| Linux arm64 (deb, rpm, AppImage) | Linux arm64 | MC-1978 added `xdg-utils` for the arm64 AppImage build; never run. |
| macOS x64 and arm64 `.dmg`, Gatekeeper behaviour for an unsigned bundle, first run | Macs | Unsigned `.dmg` experience is unverified (readiness section 6). |
| Windows arm64 installer and smoke | Windows arm64 | MC-1978: deferred, no device. |
| Updater end-to-end (offer, signed download, install over an older version) | A published draft release signed with the fork's updater key (maintainer action, #515, T3/T7) | Needs the key and a release; none exists. |
| First signed desktop release (#515 item) | Maintainer | Not agent work. |
| Windows smoke on the signed release installer | The release installer | Only the CI unsigned test build existed here. |

Also not run: the `.bin` cancel leg of D5 (see F5), the restore-hold and "saved later than this backup" prompts on the desktop exe (no polling during D6), an upstream reader check of fork-exported `.bin` (F2), and any real-library scale (these are small synthetic files, not the 500-character library).

## Reproducing

Scratch folders and scripts (not committed): `%TEMP%\risu-1833\` (`build.ps1`, `w1\`, `d1\`, `d3\`, `i1\`, `art\`). Commands that matter: `node Agents\Tools\save-gen\synth-bin-gen.mjs --out <scratch>\up-small.bin --seed 1337 --scale small --assets 20 --asset-bytes 1024-4096`; `node Agents\Tools\save-gen\synth-bin-verify.mjs --manifest <m.json> --bin <exported.bin>` and `--bin-a <a.bin> --bin-b <b.bin> [--forbid-added-root-keys]`. Controller dispatches: `g1833-w1`, `g1833-w2` (web), `g1833-d1`, `g1833-d3` (desktop exe), `g1833-d2` (installer).
