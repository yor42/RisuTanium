# Desktop batch: #1833 smoke and compat rows, #1854 updater traffic, #1855 macOS (2026-12-12)

Records only; no application code changed. One session for #1833, #1854 and #1855 (lane A staged all three at once). Raw evidence is in `Agents/stages/deskbatch/evidence/` (index below); screenshots, the 387 MB and 72 MB exports and the Chrome profile stay in scratch `%TEMP%\risu-deskbatch\` and are not committed. Verdict words: PASS, FAIL, INCONCLUSIVE, NOT RUN. Verdicts are the ticket session's; they rest on the commands named in each row.

## Verdict per issue (the line lane A may act on)

| Issue | Verdict |
|---|---|
| #1833 | **open: every PC-runnable row ran on current main (0.1.1) and passed. What is left is hardware this PC does not have: Linux x64 deb/rpm/AppImage runtime (including the #1942 Register dialog and `xdg-mime query filetype x.risum`), Linux arm64, macOS x64/arm64 `.dmg` first run, Windows arm64, and the signed-release installer smoke (#515).** No PC work remains. Lane A may hand-close #1833 once the owed-hardware list below is carried by #515 or a hardware ticket; I did not close it. |
| #1854 | **open (narrow): the native updater's endpoint, boot-time request count, fail-closed behaviour and untrusted-certificate abort are OBSERVED, again, on the build that carries tauri-plugin-updater 2.14.1. NOT RUN: signature verification end-to-end and offer, download and install over an older version; both need the first published release signed with the fork's key (#515).** Recommendation: add the two legs as one checkbox on #515, then close #1854. |
| #1855 | **open: cannot run here and is a maintainer release step.** What must be confirmed, by whom, is in section 4. |

No row failed, so no bug issue was filed and no red finding goes to the maintainer. Three small observations (section 3, F7 to F9) are minor and are not filed; lane A decides.

## 1. Audit and dedupe (briefs go stale)

- **#1854 was already largely answered** by `Agents/Findings-2026-12-12-1854-updater-traffic.md` (merged): one `CONNECT github.com:443` per boot with UA `tauri-plugin-updater/2.13.3`, fails closed and silent, untrusted certificate aborted (alert 48). Re-observed here on the new binary (section 2.4), not re-derived from scratch. Its own "NOT RUN" legs (signature, install) are unchanged and are the only reason #1854 stays open.
- **#1833 had a full desktop pass on 2026-12-11** (`Agents/Findings-2026-12-11-desktop-smoke.md`, PR #1849, `origin/main` `3f75f10c8`). Main has changed in that code since: #1851 (a `.bin` export carries only referenced assets), #1853 (cancelled native dialog stays silent by decision MC-10860), #1847 (updater 2.14.1), #1850 (AppImage Register dialog, merged as PR #1942), #1709/#1726 (binary store2 put batch, wait in Rust at commit) and the 0.1.1 identity (#1830). So the rows were re-run on current main, not copied. Open items of the old findings and where they landed: F1 resolved (section 2.2), F3 isolated (2.3), D5 closed by decision, D1c replaced by the native capture, the AppImage MIME proposal was decided and shipped (#1850 closed).
- **#1855**: nothing runnable on this PC. Facts that bear on it are collected in section 4.

## 2. What was run, on what

| Item | Detail |
|---|---|
| Code | `origin/main` `753a78887`, worktree `claude/deskbatch` clean, `node_modules` junction to the main checkout (lockfile identical). |
| Desktop exe | `pnpm tauribuild` then `cargo build --release --features custom-protocol` in `src-tauri`, own `CARGO_TARGET_DIR` under scratch (incremental on the earlier scratch target, 3 min 15 s), heavy-job slot A. `risuai.exe` copied to `risuai-main.exe`, SHA-256 `C2D176505554BDFE00DF71AE0B388164294C7C626DF3D859D000E067283B5C97`, 82,854,400 bytes. Version string in the app: `0.1.1-up2026.10.295`. |
| Web build | production `dist` of the same commit served by `server/node/server.cjs` on 127.0.0.1:6011 (scratch cwd, empty `save`), own Chrome through `Agents/Tools/chatshell-cdp/launch-chrome.mjs` (CDP 9470; command line read back from `out/launcher.log`: resolver rules `MAP *.risuai.xyz ~NOTFOUND` and the proxy belt). This is a production `dist` run, not the dev server. |
| Installer | CI artifact of `desktop-test-build.yml` run 48795159724 (commit `c582ce865`, the #1830 merge, unsigned): `RisuTanium_0.1.1_x64-setup.exe`, SHA-256 `FF28CDC5CC26D2998955EF7B0CD9D212214728C8C1A27379716FBF90A3F355E3`, 63,676,571 bytes in the zip artifact. It predates #1850 and the #1709/#1726 changes (none is Windows-installer relevant); the exe it installed is 82,186,240 bytes, SHA-256 `D6B7654C4B3292B6168BD3E2B35FCBA217334EA00AA55B230191840259448528`. The 0.1.0 installer of run 47989209080 was used only for one A/B (F7). |
| Fixtures | Synthetic: `up-small.bin`, seed 1337, 68,304,543 bytes, SHA-256 `8AA4EE70FEB3D48F71D75ADF9FD3B3BC6D6D8DBB5C36854B97B88D9450F39E7C` (same file as 2026-12-11: 52 characters, 92 chats, 8 modules, 299 assets) and its manifest. |
| Machine | The maintainer's Windows 11 PC (build 26300), WebView2 158.0.4370.61; best-case hardware, so no performance claim; x64 only. |
| Profile | The desktop sandbox profile (`%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.risutanium`), synthetic-only since 2026-11-16. Top-level names read before the first run (assets, consent, database, derived, inlays, modeldata, store2, store2-commit, store2-owner, store2-sweep; `.folder-roots` and `EBWebView` locally); nothing unexpected; the content the pages showed was synthetic (`Synthetic N` characters, `S5U3` workspace and server from the earlier #1269 rows). Contents and mtimes were not compared. |
| Containment | Desktop exe spawned with Node `child_process.spawn` (`shell:false`) with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` = CDP on loopback 9742 (9743 for the updater runs), `--host-resolver-rules="MAP * ~NOTFOUND,EXCLUDE localhost,..."`, `--proxy-server=http://127.0.0.1:9`; the msedgewebview2 command line read back before the first step (`evidence/d-exe-webview-cmdline.txt`, `i2-installed-webview-cmdline.txt`). `HTTPS_PROXY` and `HTTP_PROXY` pointed at a dead loopback port 9 for the desktop rows and at the capture proxy for the updater rows, so the Rust side was contained too. One slip: section 6. |
| OS input | The maintainer answered "I'm away: run now" through AskUserQuestion this session. OS-level input was used only as Win32 window messages (WM_SETTEXT, BM_CLICK) to the app's own native Open and Save dialogs and, for one uninstall, to the NSIS uninstall wizard; never a UIA tree dump, never a folder listing. The page was driven only through CDP. The web rows used no OS input. |

## 2.1 Verdicts

| Row | Verdict | One line |
|---|---|---|
| D1 desktop exe launch smoke | PASS | Page `http://tauri.localhost/`, title `RisuTanium`, Tauri bridge `object`, home renders in 52 to 118 ms of CDP attach, no dialog. |
| D1b persistence across relaunch | PASS | After an explicit kill and relaunch: same version string, `50 characters`. |
| D1c native updater traffic at boot | PASS (observed) | See 2.4. Replaces the 2026-12-11 INCONCLUSIVE. |
| D2 `.bin` restore (upstream shape), native Open | PASS | Both "Load this backup?" and "Are you sure?" confirms, native Open, home shows `50 characters`, version unchanged; the info dialog about archived characters appeared once. |
| D3 `.bin` export, native Save, warnings first | PASS | Six prompts before the dialog (below), file written: 386,993,356 bytes, SHA-256 `BB0BD885E4011ED0FD51A7D4428CA671419F081374A1FF9A0B0B93A94E9A027C`. Verifier against the fixture manifest: characters 52 of 52, chats 92 of 92, modules 8 of 8, assets 299 of 299, missing 0 in every kind, extra assets 0 (F1). |
| D4 `.rtb` export, native Save (the old "DV-S8-1" reading) | PASS | Prompt names that only RisuTanium restores it and points to the `.bin` path; progress card, then "Backup saved"; 68,223,328 bytes. |
| D5 cancel the native Save dialog, `.rtb` and `.bin` legs | PASS | The dialog was found and Cancel (id 2) pressed in both legs (this closes the 2026-12-11 UNCERTAIN `.bin` leg); 2 s and 7 s later no notice, toast or modal; no file written. Silence is the decided behaviour (#1853, MC-10860). |
| D6 `.rtb` restore, then `.bin` export | PASS | Restore of the D4 file; the app relaunched itself (new pid, expected reload); 50 characters; the next `.bin` export is tree-identical to D3: `synth-bin-verify --bin-a D3 --bin-b D6` exit 0, 0 differences, `inlayEntries` 5 on both. |
| W1 upstream `.bin` to fork to `.bin` (web) | PASS (F2) | 299 of 299 assets, 52 chars, 92 chats, 8 modules matched; the only differences are additive: `$.botPresets[0].slot`, `$.botPresets[1].slot` and 242 root default keys. |
| W2 fork `.bin` into a fresh profile, export again | PASS | A-versus-B with `--forbid-added-root-keys`: exit 0, 0 differences. |
| W3 `.rtb` round trip (web) | PASS (F3 closed) | Fixture, `.rtb` (68,219,946 bytes), fresh profile, restore, `.bin`: against the profile that wrote the `.rtb` 0 differences with `--forbid-added-root-keys` (the minted preset id survives `.rtb`); against the W1 export the one difference is `$.hypaV3Presets[0].id` (a per-profile default, expected). |
| W4 second restore into a populated profile, answer NO | PASS | The save folder file set (1,046 files, names and sizes) is identical before and after. |
| I1 silent install (CI installer, 0.1.1) | PASS | Exit 0 in under 14 s, per-user: Uninstall key `RisuTanium`, `DisplayVersion` 0.1.1, `Publisher` github; `%LOCALAPPDATA%\RisuTanium\RisuTanium.exe` and `uninstall.exe`. First attempt hung and installed nothing, see F7. |
| I2 installed app smoke under containment | PASS | Same bridge, title, version string, `50 characters`, no dialog in 30 s idle. |
| I3 file associations | PASS | `.risum`, `.risup`, `.charx` keys unchanged; `.byaf` set to `byaf` by the install. |
| I4 uninstall | PASS with F7 and F8 | Uninstall key, install folder and exe gone. `/S` is timing sensitive (F7). The Start Menu shortcut was not found on either installer (F8). |

The six `.bin` export prompts in D3 (verbatim in `evidence/d3-bin-export-prompts.txt`): "Save a backup?"; one task preset kept on the device only; four utility workspaces kept on the device and in `.rtb` only (two carry skills, MCP servers, hooks and so on, named); usage statistics and entered model prices left out; saved Utility and Hybrid conversations left out; **MCP servers and their secrets left out (new since 2026-12-11)**. Each states what the file lacks and that declining creates no file, which is the warn-before-lossy-export rule (MC-223). The `.rtb` prompt warns only that the file includes saved Utility and Hybrid conversations and any quoted file text.

Compatibility rows (MC-175, MC-223, MC-774): **upstream to fork** works for the tested shape on both the web page and the desktop exe with nothing lost; **fork to upstream** keeps the data tree and warns before every lossy omission; **fork-only data with no upstream equivalent** (utility workspaces, usage stats, Utility and Hybrid conversations, MCP servers, one task preset) stays in `.rtb` and is named in the `.bin` warnings (MC-774). One fixture and one seed, generated rather than written by the upstream app; encrypted risuai.xyz backups were not touched; no upstream build was run, so upstream's reader tolerating `botPresets[i].slot` is still untested (F2).

## 2.2 F1 of the old findings: resolved in effect

On 2026-12-11 the desktop `.bin` held 2,341 assets where the fixture has 299. This time the profile's `assets` folder held 2,341 files **before** the restore (count taken: `evidence/d2-assets-count-before-restore.txt`) and 2,341 **after** it, so the old files are still not removed by a restore, but the D3 export now carries exactly the 299 referenced assets (extra 0). That matches #1851. The leftover files on disk are a disk-space matter only; whether a restore ought to clear them is the held-asset policy and is not a backup-correctness issue any more.

## 2.3 W3 and F3

The 2026-12-11 run could not say whether the `.rtb` keeps the minted preset id. Exporting a `.bin` from the profile that wrote the `.rtb` and comparing it with the `.bin` of the profile that restored it gives 0 differences with `--forbid-added-root-keys`, so it does.

## 2.4 Native updater traffic (#1854), on the 0.1.1 build

Capture proxy (loopback 9852, forwards nothing; `evidence/scripts/updater/proxy.mjs`), exe spawned with `HTTPS_PROXY` and `HTTP_PROXY` pointing at it, WebView contained as above, sandbox profile, 60 s per run, CDP only.

| Observation | Result |
|---|---|
| Native request at boot, refuse mode (proxy answers 403 to CONNECT) | one `CONNECT github.com:443`, `user-agent: tauri-plugin-updater/2.14.1`, about 0.5 s after spawn; no other native request. Page after 60 s: normal home, no alert or dialog. |
| TLS mode (CONNECT tunnelled to a local TLS server with a self-signed `CN=github.com`) | the same single CONNECT, then `ERR_SSL_TLSV1_ALERT_UNKNOWN_CA` (alert 48) 18 ms later; no HTTP request sent; boot completed; no dialog. The updater does not fall back to an untrusted certificate or plain HTTP. |
| Direct sockets of the app process | `netstat -ano` sampled every 2 s for 60 s (30 samples): none for the app pid. The sampler was validated in the final refuse run by also reading the proxy's own listening socket in the same lines. It cannot see a connection shorter than 2 s (it also missed the proxied CONNECT), so this bounds long-lived direct traffic only. The TLS run used an earlier, broken sampler (its readings are empty and prove nothing). |
| Endpoint and key | unchanged from `src-tauri/tauri.conf.json` on this commit (the earlier findings compared them to the exe's strings); not re-compared on the new exe beyond the observed host. |
| Signature verification with the fork's key, offer, download, install | **NOT RUN**: needs a published release signed with the fork's key (#515); by source reading only (not observed) `Update::download` verifies before returning bytes. |

## 3. Findings

- **F1** resolved, see 2.2. **F3** closed, see 2.3. **F4** (uninstall leaves a `.byaf` key with an empty default) reproduced: before this run `.byaf` already existed with an empty default; install set `byaf`, uninstall left `[]` again. Minor.
- **F2** unchanged: fork exports add `botPresets[i].slot` and 242 root default keys; whether upstream reads `slot` is untested. Candidate follow-up needing an upstream build: not filed.
- **F5** (a six-minute wait before the native Save dialog) was not reproduced: the dialog was found by the first poll of each export and the 387 MB file was written within the same command. Not timed. The app relaunched once only, after a restore.
- **F7 silent-installer timing (minor, installer).** The first `/S` install of the 0.1.1 installer hung 120 s and was killed by my timeout; nothing was installed (no Uninstall key, no folder); cause not found (no window title was read from it). The retry installed in under 14 s and was repeated three times without a hang. `uninstall.exe /S` behaved three ways with the 0.1.1 installer: started 3 s after the app was killed it exited 0 in 0.4 s and removed nothing, then (retried) it left three `Un.exe` windows at the wizard page ("Uninstall", "Delete the application data" unchecked); started at least 10 s after the app was killed it removed everything silently, twice. The 0.1.0 installer (A/B once, 12 s wait) also removed silently. Working reading, not proven: the uninstaller's app-running check races the WebView shutdown. A human uses the wizard, which worked (checkbox read as unchecked before I clicked Uninstall).
- **F8 Start Menu shortcut (minor).** The 2026-12-11 run recorded `Programs\RisuTanium.lnk`. In this run neither installer (0.1.0 once, 0.1.1 twice) put a file at that path, at `Programs\RisuTanium\RisuTanium.lnk`, or at the user or public Desktop (exact paths tested, no folder listing). Not compared on the same day under the old conditions, so not called a regression; not investigated further. A silent install may simply skip it.
- **F9 the installer launches the app, also in silent mode.** After `/S` the setup process starts `RisuTanium.exe` itself (the process's parent was the setup process). That boot is uncontained unless the launcher environment applies; see section 6.

## 4. #1855: what must be confirmed, and by whom

Not runnable on this PC (no Mac, and I did not dispatch a workflow: the brief allows no uploads and a workflow run uploads artifacts). Nothing here is a guess; each line says how I know.

- **Are GitHub-hosted macOS runners available to this repo?** The repo is public (`gh api repos/yor42/RisuTanium`: `private:false`), so standard macOS runner minutes are not billed; plan and billing are not the question. They have been available: `desktop-test-build.yml` run 47989209080 (2026-12-08) built both darwin targets successfully (about 12 min each), `release-desktop.yml` run 47584344097 (2026-12-06) and run 44890065824 (2026-11-21) too. The 2026-12-11 run 48795159724 shows both darwin jobs `cancelled`, 0 steps, created 14:18:06Z and cancelled 14:33:07Z, exactly 15 minutes and 1 second later: the jobs never got a runner (queue or capacity), they did not fail. Whether the cancel was manual or a timeout is not visible from the run summary.
- **Does the tracked `src-tauri/Cargo.lock` hold on macOS?** Partial, executed here: `cargo metadata --locked --offline --filter-platform aarch64-apple-darwin` and `x86_64-apple-darwin` both exit 0 in `src-tauri` (the lock needs no change for either target; 356 and 357 resolved nodes, objc2 and core-foundation present; `evidence/cargo-metadata-summary.txt`). That shows the lock covers the macOS dependency graph. It does **not** show that the crates compile and bundle on macOS.
- **What only the maintainer can do (release step, #515):** from `main`, run `desktop-test-build.yml` (Actions, Run workflow) when the macOS queue is short, and confirm that **both** `Build aarch64-apple-darwin` and `Build x86_64-apple-darwin` reach their steps and finish green on the tracked lock; both use the `macos-latest` label (the Intel target is built on the same arm64 runner), so no Intel runner is needed. If the jobs queue for more than about 15 minutes again, re-run later rather than cancel and call it a failure. Then record the run id on #1855 and #515. A first run of the unsigned `.dmg` on a Mac (Gatekeeper behaviour, first launch) is the separate hardware row owed under #1833.
- I could not check whether `release-desktop.yml`'s per-target lock checks (`EXPECTED_LOCKS`, lines 346 and 383) have ever run against the tracked lock; the only release-desktop run (2026-12-05) predates the tracked lock (#1846, 2026-12-11).

## 5. Owed: rows that need hardware or a release (carry to #515 or a hardware ticket)

| Row | Needs |
|---|---|
| Linux x64 `.deb`, `.rpm`: install, first run, uninstall, `xdg-mime query filetype` on the current commit | Linux x64 (Debian/Ubuntu and Fedora/RHEL family) |
| Linux x64 AppImage: first run, the #1942 Register / Not now dialog (accept, decline, moved AppImage), no-FUSE behaviour, `xdg-mime query filetype x.risum` | Linux x64 desktop |
| Linux arm64 (deb, rpm, AppImage) | Linux arm64 |
| macOS x64 and arm64 `.dmg`, Gatekeeper, first run | Macs, plus the #1855 confirmation above |
| Windows arm64 installer and smoke | Windows arm64 |
| Updater: signature check, offer, signed download, install over an older version | first signed release (#515) |
| Smoke on the signed release installer | the release installer (#515) |
| Whether upstream RisuAI reads a fork `.bin` with `botPresets[i].slot` (F2) | an upstream build |
| Restore-hold and "saved later than this backup" prompts on the desktop exe: not caught again (the poll after the restore found the app already at the home screen) | a polling run started before the native Open |

## 6. Deviations (disclosed)

- **Downloads folder.** Chrome's download directory was not held for the web run (a helper that held the setting in a separate process did not apply to the page's later downloads). Four exports (`local-20261212.bin` three times, `.rtb` once) landed in the maintainer's `Downloads`. Each was a synthetic export from this run and was **moved, not deleted**, by its exact path into scratch right after its row. One `ls Downloads | grep -c` printed only a count of matching names (a folder listing in effect, no names shown).
- **Uncontained boots.** The silent installer starts the app itself (F9), outside my launcher environment. Four such boots happened: one about a minute (the first 0.1.1 install, the process was the setup's child; killed by pid after I saw it), and three of at most about 14 s (two 0.1.1 installs and the 0.1.0 A/B), each killed by image name. These boots could make the app's own start-up fetches (`openrouter.ai`, `raw.githubusercontent.com`) and the updater request to `github.com`; nothing observed them, and no RisuAI or Realm host is in that list (Realm content stays behind "Agree and show"). The profile's top-level names were unchanged.
- **Sandbox content replaced.** D2 restored the fixture over the sandbox profile (the row's purpose; its prompts say all current data will be lost), so whatever the earlier #1269 rows had put into `.bin`-carried data was replaced; the device-only data (utility workspaces, one MCP server, saved Utility conversations) stayed, as the export prompts show.
- **Window messages to an NSIS wizard.** Three `Un.exe` windows (F7) were driven by BM_CLICK on the Uninstall button after reading the "Delete the application data" checkbox as unchecked; the three leftover wizard processes were then stopped by pid and their `~nsu*.tmp` temp folders deleted.
- **Tooling slips.** A first dialog helper waited for a process named `risuai` while the exe was copied as `risuai-main.exe`; a backgrounded helper had to be stopped; a path with `$1` created `d3out$1.bin` in scratch (renamed). The old netstat sampler was broken (2.4). The build was not checked for `VITE_RISU_MEASURE`.
- No signing material was read; no upload; no external-service probe; no Linux, macOS or arm64 row run.

## 7. Evidence index (`Agents/stages/deskbatch/evidence/`)

`verify-*.json` are condensed `synth-bin-verify` results (counts and difference paths, not the 242-key lists): w1-manifest, w1-ab, w2-ab, w3-a-vs-b, w3-w1-vs-b, d3-manifest, d6-ab. `updater-*`: the proxy logs and netstat readings of 2.4. `d3-bin-export-prompts.txt`, `d4-rtb-export-prompt.txt`, `d2-assets-count-before-restore.txt`, `w4-before-set.txt` and `w4-after-set.txt` (the 1,046-file lists compared), `d-exe-webview-cmdline.txt`, `i2-installed-webview-cmdline.txt`, `i1-*.json` (registry and folder state before, after install, after uninstall), `cargo-metadata-summary.txt`. `scripts/` holds the helpers (web, desktop, updater, installer) with their scratch paths unchanged; they run from a scratch copy and are reference, not a supported tool.

## 8. Reproducing

`pnpm tauribuild`, then `cargo build --release --features custom-protocol` in `src-tauri` with `CARGO_TARGET_DIR` outside the repo. Web: `scripts/web/start.mjs server` and `chrome`, `restore.mjs`, `export.mjs`. Desktop: `scripts/desktop/launch.mjs`, `nav.mjs`, `yes.mjs`, `dlg.ps1 -Act|-Cancel`, `exportbin.sh`. Updater: `scripts/updater/run.mjs refuse|tls`. Verify with `node Agents/Tools/save-gen/synth-bin-verify.mjs --manifest <m.json> --bin <file>` or `--bin-a <a> --bin-b <b> [--forbid-added-root-keys]`.
