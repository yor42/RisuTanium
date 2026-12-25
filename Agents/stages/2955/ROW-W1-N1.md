# Rows W1 and N1 of the 0.1.5 release (#2955), 2026-12-25

Refs #2955. Docs only; no application code changed. Steps and expected results: `PRECHECKS.md`, section 6. The ticket session ran and judged the rows itself, on one Windows 11 PC (x64), with synthetic data only. Raw evidence (screenshots, exports, reports, file lists, scripts) stays in scratch under `%TEMP%\risu-b715\rel015w1\` and is not committed; the paths below are relative to that folder. "Session output" marks an observation that was printed during the run and not saved as a file.

| Row | Verdict |
|---|---|
| W1, Windows: draft 0.1.5 over the published 0.1.4 | **PASS** |
| N1, Node server | **PASS**, with the setup limits named below |

## Inputs

| Item | Value |
|---|---|
| 0.1.4 installer | `RisuTanium_0.1.4_x64-setup.exe`, 63008994 bytes, SHA-256 `024a548bed49e8629c1a9855b0f03b1f2c21c72488b8ad0c6b90e7b9e6706ca8`, equal to the digest of the v0.1.4 release asset (target `5c72b686f`) |
| 0.1.5 installer | `RisuTanium_0.1.5_x64-setup.exe`, 63259615 bytes, SHA-256 `cd1c1cc4d900d3e973ae2182ceba775212ce129903d357cbe61cfdc41ccef47d`, equal to the digest of the draft asset; read before the row and again after N1 (session output) |
| 0.1.5 signature | Valid against the public key in `src-tauri/tauri.conf.json` at `038304591`; signed comment `file:RisuTanium_0.1.5_x64-setup.exe version:0.1.5`. The same check accepts the 0.1.4 pair and rejects a file with one changed bit (`scripts/verifysig.mjs`, `evidence/sig-015.txt`) |
| Library | `fx/lib.bin`, 320073113 bytes, SHA-256 `c1bbbe9a87b9c577bf53651010ef36a437fa2e6b5d3fabaf67b87abe820dfaf6`: 52 characters (2 in Trash, 2 groups), 86 chats, 8 modules, 1979 assets |

The 0.1.5 installer was used before build run 51776566226 had ended (its macOS job had no runner yet), as lane A asked. The Windows x64 job had succeeded when the digest was read the second time.

Containment: the WebView ran with a dead proxy, and the app's native requests went through a local proxy that refused everything. Its log holds only refused requests to `github.com` (`proxy.log`).

## Upstream RisuAI on the same PC

RisuTanium uses another product name, identifier (`io.github.yor42.risutanium`), install folder (`%LOCALAPPDATA%\RisuTanium`), data folders and uninstall key. No RisuTanium folder existed before the run. The "Before" values and that check are session output; the "After" values can be counted again.

| Upstream folder | Before | After |
|---|---|---|
| `%LOCALAPPDATA%\RisuAI` | 5 files, 71009542 bytes, latest write 2026-11-10T02:38:13Z | same |
| `%LOCALAPPDATA%\co.aiclient.risu` | 739 files, 288754671 bytes, 2026-11-10T07:10:51Z | same |
| `%APPDATA%\co.aiclient.risu` | 238697 files, 23035639249 bytes, 2026-11-10T07:09:04Z | same |

The installer also registers `risuailocal://` and the file types `.risum`, `.risup`, `.charx` and `.byaf` to RisuTanium, in both versions. Before the run `risuailocal` was not registered here (session output), and the four file types were registered (`reg/`) to classes that did not exist (session output). They now open RisuTanium. Upstream also declares `risuailocal` and at least `.risum`, `.risup` and `.charx`, so on a PC where upstream holds them the install could take them over; this was not tried.

## W1

| Expected | Observed | Evidence |
|---|---|---|
| The install is accepted | Silent install (`/S`), exit code 0 (session output); `ProductVersion` and `DisplayVersion` 0.1.5. None of the 2682 files in the `%APPDATA%` data folder was gone, new or changed after it. The `%LOCALAPPDATA%` data folder, which holds the tray setting, was not listed at that point | `evidence/files-roaming-014.json`, `files-roaming-installed.json` |
| No recovery or empty first-run screen | The app started in the chat that was last open on 0.1.4 | `shots/w1-10-015-first.png` |
| Same counts and pictures | `Version 0.1.5-up2026.12.242`; 50 characters, Trash 2, 23 of 23 home pictures, 24 of 24 chat pictures, the same chat height; all equal to 0.1.4 (its chat figures are session output, but the first chat screenshots of both versions are byte-identical) | `evidence/census-014-a.json`, `census-015.json`, `chat-015.json`, `shots/w1-06-chat.png`, `w1-10-015-first.png` |
| Same device setting | "Keep running in the tray", switched on in 0.1.4, was on; closing the window hid the app and a second start brought it back (session output) | `evidence/tray-015.json`, `shots/w1-11-015-tray.png` |
| The edit is kept | With the tray switched off, a chat message edit was saved with its button and the window close was sent 5 ms later. The process exited 0.14 s after that, and the edit was there after a restart | `evidence/editclose.txt`, `shots/w1-14-edit-kept.png` |
| The export matches apart from the edit | `.bin` from 0.1.4 against `.bin` from 0.1.5: 1979 of 1979 assets, 52 characters, 86 chats and 8 modules present. Two fields differ: the edited message and that character's `lastInteraction` | `evidence/fielddiff.txt`, `verify-014-vs-015.json` |

After the edit and the last close, 4 files in `store2` were gone, 5 were new and `store2-commit` had changed. The export comparison above was made in the same state and shows no loss.

`synth-bin-verify.mjs` exits 1 on each comparison. Against the fixture it reports 247 root settings that the app adds with its defaults, changed preset defaults, and, for the opened character, added defaults, `lastInteraction` and `fmIndex`; between the two exports it reports the two fields above.

## N1

The message texts and versions quoted for N1 were read from the pages by script (`scripts/row1.mjs`, `row3.mjs`, `row4.mjs`, `row4b.mjs`). That is session output; the screenshots and the save folder (`n1save/`) were kept.

Setup:
- 0.1.4: `server` and `dist` from the published image `ghcr.io/yor42/risutanium:v0.1.4` (index `sha256:ce21ec78...`, revision label `5c72b686f`), run with Node on Windows.
- 0.1.5: `server/node` from `038304591`, which has no change against 0.1.4. No local web build was made, because a build needs 14 GB of free memory here and 10 to 11.5 GB were free when it was checked. The web app was read out of the installed 0.1.5 app instead. Desktop and server use one Vite configuration, and the platform is chosen at run time. Theme pack files were not copied, and static files that could not be read came from the 0.1.5 source.
- One Chrome with two tabs, one server at a time on `127.0.0.1:6741`, the same scratch save folder for both versions, and a local mock model. No schedule runner was paired, so the test changed the server's `/api/caps` answer to `scheduleRunner: true`; without it a server page keeps Hybrid and Utility closed.

| Step and expected | Observed | Evidence |
|---|---|---|
| 1. Tabs A and B on the 0.1.4 server | Both showed 0.1.4 and the same Hybrid conversation, in a workspace with one file | session output |
| 2. Server replaced, only B reloaded | B ran 0.1.5 with the same conversation and file; A still ran the 0.1.4 page | session output |
| 3. B changes the file and the conversation, then A changes the conversation: A stops, the store keeps B's version | After B's change A showed "Another tab saved changes to your data. Reload to see them. Nothing in this tab is unsaved." with Reload and "Keep reading (this tab cannot save)". Text sent in A after that was not added. After its reload A showed B's message and B's file size, 50 B (session output) | `shots/n1-20b-B-replaced.png`, `n1-21-A-stopped.png` |
| 4. Both tabs on 0.1.5 change the same conversation: the question appears, "keep both" keeps both after a reload | The question appeared in A with "Keep both" preselected. After Apply and a reload, both tabs listed the conversation with B's text and a "(Copy)" with A's text (session output); the save folder holds both texts and the copy | `shots/n1-22-question.png`, `evidence/n1-store.txt` |

In step 3 the page of 0.1.4 also showed one browser alert: "The server has been updated or the network connection has been lost. Please refresh the page." (session output)

Discarded: a first try of step 3, in which the script left B's "Replace them" question open, so B had not sent anything and A's text "A changed this on 0.1.4" was saved normally. The row was started again from step 1 on the same save folder, so that text was already in the conversation. In the counted run A sent the same words again; the conversation still held them once.

## Open observation

All of this is session output.

Once, the first reload of a 0.1.4 tab after the server swap did not finish: the page did not answer for more than a minute, used no processor time and had no dialog open, and the tab was closed. Free memory (commit) was 3.6 GB at that time. It did not happen again in 5 more swaps with a reload or in 5 plain reloads of 0.1.5. The cause is not known; the test script or low memory may have caused it. No issue was filed.

## Not checked

- The app's own update offer. It was run after publishing; see "Update offer after publishing" below.
- The installer's visible windows, Windows arm64, and an install where upstream holds the `risuailocal` link type.
- W1 with Hybrid or Utility conversations, workspaces, assistants or schedules: the profile had character chats only.
- N1 with a paired schedule runner, in the published 0.1.5 server image (it does not exist yet), or with a web app built for the server.
- One run per row on one PC.

An independent check (`doc-verifier`) of an earlier text of this record confirmed 30 of 46 claims and asked for corrections to 16; both verdicts stood. The corrections are in this text and were not checked again.

## State left behind

RisuTanium 0.1.5 and its synthetic data stay installed on the PC, closed, with the tray switch off. `risutaniumlocal`, `risuailocal`, `.risum`, `.risup`, `.charx` and `.byaf` now open RisuTanium on this PC. This describes the state after N1; the state after the update offer is given in its section. No server, browser, proxy or mock of this run is still running.

## Device rows (MC-2713)

| Row | Gating | Platform | Build | Profile and data | Verdict |
|---|---|---|---|---|---|
| DV-2955-W1 install over 0.1.4 | 0.1.5 release | PC desktop, NSIS, x64 | published 0.1.4 to draft 0.1.5 | synthetic, empty profile at start | PASS |
| DV-2955-N1 server swap, two tabs | none (recommended) | Node server on the PC, Chrome | 0.1.4 to 0.1.5 | synthetic, scratch folder | PASS |

## Update offer after publishing (`PRECHECKS.md`, section 7 item 2, Windows)

**Verdict: PASS.** Run on 2026-12-25 from 23:42 to 23:58 local time, on the same PC and synthetic profile, against the public release (published 2026-12-25T14:38:16Z) and its public `latest.json`. No mock update server. Evidence is in `offer/` of the scratch folder.

Preparation: the profile was backed up, and the published 0.1.4 was installed silently over 0.1.5; none of the 2683 files in the `%APPDATA%` data folder changed. On 0.1.4, with GitHub refused by the local proxy, the tray setting was switched on and the counts were taken. For the update the proxy allowed only GitHub's release hosts.

| Point | Observed | Evidence |
|---|---|---|
| The offer appears without help | After an ordinary start, with nothing clicked: "Update available", Installed 0.1.4, New version 0.1.5, buttons "Not now" and "Install and restart" | `offer.json`, `shots/of-02-offer.png` |
| Its notes | Exactly the `notes` of the public `latest.json` (3885 characters); the box scrolls to its end | `latest.json`, `offer.json`, `shots/of-03-offer-end.png` |
| Download | 63259615 bytes, SHA-256 `cd1c1cc4d900d3e973ae2182ceba775212ce129903d357cbe61cfdc41ccef47d`: the published installer and the one used in W1 | `watch.txt` |
| Install and restart | Click at 23:55:57, installer started by the app at 23:56:08, 0.1.5 started by the installer at 23:56:19. `ProductVersion` and `DisplayVersion` 0.1.5 | `click.txt`, `watch.txt` |
| Version line | `Version 0.1.5-up2026.12.242` | `after-first-start.json` |
| Data | The same counts and pictures as before (50 characters, Trash 2, 23 of 23 home pictures). After the update and one close, none of the 2683 files in the `%APPDATA%` data folder was gone, new or changed. A `.bin` export has 0 differences from the 0.1.5 export made in W1 | `census-before.json`, `census-after.json`, `files-before.json`, `files-after.json`, `verify-export.json`, `fielddiff.txt` |
| Device setting | The tray setting was still on | `tray-after.json`, `desktop-shell-after.json` |
| No further update | On both starts of 0.1.5 the app asked GitHub and showed no offer | `after-first-start.json`, `after-second-start.json`, `proxy.log` |

Limits:
- That the updater checked the signature is inferred from the update completing. The signature of the same file was checked offline in W1. A wrongly signed file was not tried.
- One run, Windows x64 only. "Not now" was not pressed. The profile had character chats only.
- The app was started for the update with 4.9 GB of free commit, just under this PC's 5 GB rule.
- This section was not checked by a second reader.

State left behind: RisuTanium 0.1.5 installed and closed, with its synthetic data and the tray setting on. The updater's folder `%TEMP%\RisuTanium-0.1.5-updater-*` stays behind. The three upstream RisuAI folders have the same file counts, sizes and latest write times as in the table above.

| Row | Gating | Platform | Build | Profile and data | Verdict |
|---|---|---|---|---|---|
| DV-2955-U1 the app's own update offer | #2955 closeout | PC desktop, NSIS, x64 | published 0.1.4 to published 0.1.5 | synthetic | PASS |
