# PC batch re-run: #1833 desktop rows and #1854 updater capture on 8ca3aeb8b (2026-12-14)

Records only; no application code changed. Refs #1833, #1854 (no closing keywords). Evidence: `Agents/stages/pcbatch/evidence/`; the exports, the build and the scratch profile stay in `%TEMP%\risu-pcbatch\` and are not committed. Verdicts are the ticket session's and rest on the commands named below.

## Why this exists

`Agents/Findings-2026-12-12-deskbatch.md` (PR #1973) already ran every PC-runnable row on `753a78887` and passed them; the MIME decision shipped in #1850 (PRs #1856, #1942). The staging brief for this session predated that. The maintainer chose a narrow re-run (AskUserQuestion, 2026-12-14) because `src-tauri` changed since: the native `.rtb` export route (#1985, `rtb_native.rs`, all routes off) and the Android/desktop copy and store2 changes. This document covers only that re-run; the owed-hardware list in the deskbatch findings stands unchanged.

## Verdict per issue

| Issue | Verdict |
|---|---|
| #1833 | **open, unchanged: the PC rows that #1985 and later changes could affect (launch, `.bin` restore, `.bin` export, `.rtb` export, cancel, `.rtb` restore then `.bin` export) PASS again on `8ca3aeb8b`.** Still owed, hardware this PC lacks: Linux x64 deb/rpm/AppImage runtime (incl. the #1942 Register dialog, `xdg-mime query filetype x.risum`), Linux arm64, macOS `.dmg` first run, Windows arm64, and the signed-release installer smoke (#515). |
| #1854 | **open (narrow), unchanged: endpoint, one `CONNECT github.com:443` per boot (`tauri-plugin-updater/2.14.1`), fail-closed with no dialog, and the abort on an untrusted certificate (alert 48) reproduce on `8ca3aeb8b`.** NOT RUN: signature verification end to end, and offer/download/install over an older version; both need the first release signed with the fork's key (#515). No GitHub release exists yet (`gh release list` is empty). |

## What was run, on what

| Item | Detail |
|---|---|
| Code | `origin/main` `8ca3aeb8b`, worktree `claude/pcbatch` (no code edits), `node_modules` junction. `pnpm tauribuild`, then `cargo build --release --features custom-protocol` with `CARGO_TARGET_DIR` under scratch, heavy-job slot A, 4 min 29 s incremental. |
| Exe | `risuai-main.exe`, 83,250,688 bytes, SHA-256 `66A90891F094C6D05F69EA4D2C6F8BB4C8999A1C9DD145DB099F1E38236A02F1`. App version string `0.1.1-up2026.10.295`. |
| Fixture | Synthetic `up-small.bin`, seed 1337, 68,304,543 bytes (the deskbatch fixture and manifest, 52 characters, 92 chats, 8 modules, 299 assets). |
| Profile | The desktop sandbox profile: `%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.risutanium` did not exist at start (read before the first run), so every run began as a new empty profile and the first screen was the first-run setup. `co.aiclient.risu` is the maintainer's upstream app and was not touched or listed. |
| Containment | Exe spawned with `child_process.spawn` (`shell:false`): `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` = CDP on loopback 9742 (9743 for updater runs), `--host-resolver-rules="MAP * ~NOTFOUND,EXCLUDE localhost,..."`, `--proxy-server=http://127.0.0.1:9`; `HTTPS_PROXY`/`HTTP_PROXY` at a dead port 9, or at the local capture proxy for the updater runs. The capture and containment routed every request to a dead or local proxy and the host resolver mapped other names to nothing; no connection to an external host was observed in the proxy logs or the netstat samples of the app pid. |
| OS input | The maintainer answered "Away: run now" through AskUserQuestion. Used only: Win32 window messages (`WM_SETTEXT`, `BM_CLICK`) to the app's own native Open/Save dialogs; page driven through CDP. No UIA dump, no folder listing, no window capture. |

## Rows

| Row | Verdict | One line |
|---|---|---|
| D1 launch | PASS | Page `http://tauri.localhost/`, title `RisuTanium`, Tauri bridge `object`, first-run setup renders at once, no crash dialog. |
| D1c native updater at boot, refuse mode | PASS (observed) | Proxy log: one `CONNECT github.com:443`, `user-agent: tauri-plugin-updater/2.14.1`, refused by the proxy (refuse mode answers 403 in `proxy.mjs`; the log records the CONNECT, not the reply); the page shows only the first-run "new empty profile" notice and no updater dialog. |
| D1c native updater at boot, TLS mode with an untrusted certificate | PASS (observed) | Same single CONNECT; the proxy logged `tlsClientError` unknown-CA (alert 48) and no data; the page shows no updater dialog. Fail closed. |
| D2 `.bin` restore via the first-run "Restore a backup", native Open | PASS | Both confirms ("Restore from a backup?", "Continue with the restore?"), native Open given the fixture, one info dialog about archived characters, home shows `50 characters`. |
| D3 `.bin` export, native Save | PASS | One prompt ("Save a backup?"); file written, 72,419,916 bytes, SHA-256 `556226E3E21546E2A8803A2B63E7E897992D5E94FB49D8A4A65EF3E4CB92616F`. Verifier against the fixture manifest: characters 52/52, chats 92/92, modules 8/8, assets 299/299, extra 0, missing 0; the one reported difference is the known additive `botPresets` change plus 242 added root default keys (deskbatch F2), same as 2026-12-12. |
| D4 `.rtb` export, native Save | PASS | Prompt says only RisuTanium restores it and points to "Save Backup Locally" for upstream; "Backup saved" notice; 68,217,923 bytes, SHA-256 `479ABDA16B1D4F441B9DE99450C2A38EE32DA739C06CBAEE38C820656F02EB74`. |
| D5 cancel the native Save dialog, `.rtb` and `.bin` legs | PASS | Cancel (id 2) pressed in both legs; no notice, toast or modal afterwards, no file written (silent by decision, #1853). |
| D6 `.rtb` restore, then `.bin` export | PASS | Restore of the D4 file relaunched the app (new pid), `50 characters`; the next `.bin` export (72,420,132 bytes) is tree-identical to D3: `synth-bin-verify --bin-a D3 --bin-b D6` exit 0, 0 differences, 0 added root keys. |

Differences from 2026-12-12 that are expected, not defects: the exports are 72 MB, not 387 MB, and `inlayEntries` is 0, not 5, probably because the profile was empty and fresh (no inlays accumulated from earlier runs; inference, not traced); the `.bin` export showed one prompt, not six, probably because the fixture has none of the fork-only data (utility workspaces, usage statistics, Utility/Hybrid conversations, MCP servers) the six omission prompts name (inference: the condition was not traced in code). A fixture that carries that data was not run this time: the omission prompts are therefore re-observed only for the empty case.

## Observations (not filed; lane A decides)

- **O1: two outgoing page requests at boot with no configuration.** The desktop exe's page, on an empty profile, requested `https://openrouter.ai/api/v1/models` and `https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json` (both failed `ERR_PROXY_CONNECTION_FAILED` under containment, so nothing left the machine; seen in the CDP log). Neither is RisuAI or Realm, so the no-community-service rule is not engaged, but a fresh install reaching two third-party hosts before the user has chosen a provider is a privacy-posture question the maintainer may want to decide. Not traced to its source in this session.
- **O2: harness, not product.** Native Save/Open dialogs stack when a window-message helper is started while an earlier one is still waiting (five stacked "Save As" windows, one showing an error task dialog with only an OK button). It happened after I started the `.bin` export helper through a backgrounded shell and then killed it mid-run; a single clean attempt from a fresh launch worked. Not reproduced with a single helper; no product claim. The deskbatch helper `dlg.ps1` picks the first dialog and is fragile when two exist; the scratch copy now picks the dialog that has an Edit control.
- **O3: restore-hold prompts** and the other deskbatch observations (F7 to F9) were not re-run.

## What stays unverified

Everything in the owed list under #1833 above (Linux, macOS, Windows arm64, signed-release installer), updater signature verification and install over an older build (#515), and whether upstream reads a fork `.bin` with `botPresets[i].slot` (needs an upstream build). A signed release is the trigger for the next run; there is none today.

## Reproduce

Build as in the deskbatch findings (section 8 there). Scripts are the `Agents/stages/deskbatch/evidence/scripts` set; the scratch copies used here differ only in paths and in `dlg.ps1` selecting the dialog with an Edit control. Verify with `node Agents/Tools/save-gen/synth-bin-verify.mjs --manifest <m.json> --bin <file>` or `--bin-a <a> --bin-b <b>`.
