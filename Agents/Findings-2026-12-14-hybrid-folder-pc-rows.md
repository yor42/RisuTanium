# Hybrid real-folder tools: Windows PC rows H1 to H4 (#1919), 2026-12-14

Observations and verdicts for the PC rows of PR #2058 (branch `claude/hybridfolder`, Hybrid gets the `folder_*` tools under the Utility rules, MC-11880 to MC-11882, MC-11920). Rows as defined in `Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md` (tests and device/PC rows). Docs only: no application code changed. Raw evidence (screenshots, mock request log, command-line read-backs) stays in scratch under `%TEMP%\risu-b715\h1h4\` and is not committed. The maintainer chose "run PC rows first" on 2026-12-14.

## What was run, on what

| Item | Detail |
|---|---|
| Code | `origin/claude/hybridfolder` head `30720c25b1bc3b9fcc1c916c26056dfc95db555e`, detached scratch worktree, `git status` empty at build. |
| Desktop exe | `risuai.exe` (Tauri 2 release exe): `pnpm tauribuild` then `cargo build --release --features custom-protocol` in `src-tauri`, own scratch `CARGO_TARGET_DIR`; cargo 6 min 25 s, finished 2026-12-14 15:04 local. 83,254,784 bytes, SHA-256 `FDB0F57868C843F493EC487E13687F1134FC5F9F696AA42CD63CC454FB3B6C2D`. Heavy-job slot A held for the build and released. Version string on the home screen: `0.1.1-up2026.10.295`. |
| Profile | The declared synthetic-only desktop sandbox: `%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.risutanium`, folders created 2026-12-14 07:39 (after the 2026-11-16 reset), top-level names the usual set (`assets consent database derived store2 store2-commit store2-owner store2-sweep`, `EBWebView`, `.cookies`, `.folder-roots.json`), content `Synthetic N` characters and groups only, nothing unexpected. Top-level names identical before and after the run. Contents were not compared. |
| Containment | Spawned by Node `child_process.spawn` (`shell:false`), `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` = CDP port 9742 on loopback, a host-resolver block that maps every host to not-found except `localhost` and `127.0.0.1`, and `--proxy-server=http://127.0.0.1:9`. The read-back of the msedgewebview2 command line shows `--remote-debugging-port=9742` and `--proxy-server=http://127.0.0.1:9`; the `--host-resolver-rules` read-back printed an empty value because the value is quoted and holds spaces, so the block was set (same launcher as the 2026-12-11 desktop smoke) but its effective value was NOT read back here. **Scope: WebView2 traffic only**; native-side requests (updater check) were not observed or blocked. |
| Model endpoint | A scratch Node mock on `127.0.0.1:9481` (my own script, outside the repository): answers `/v1/chat/completions`, one armed tool call per request, then a plain-text reply that echoes the tool result. App settings: Custom API, URL `http://127.0.0.1:9481/v1/chat/completions`, request model `mock-h1h4`, streaming off, no key. No RisuAI/Realm or other external service was contacted by me. |
| Workspace folder | `%TEMP%\risu-b715\h1h4\ws` with three synthetic files: `notes.txt` (`SYNTH-NOTE-1 <b>bold?</b> **star** line one` and a second line), `edit.txt` (`ORIGINAL-CONTENT-A`, `second line`) and `.env` (`SYNTH_FAKE_VALUE=not-a-real-key`). Bound through the app's own Choose folder dialog. |
| Preset | Task preset `H1H4 Persona preset`, persona `PERSONA-H1H4 speak plainly`, model Custom API; workspace `Workspace`, Hybrid mode. |
| Input | The page was driven only through CDP. OS-level input was limited to the app's own native folder picker (class `#32770`, edit 1152 set with `WM_SETTEXT`, button 1 with `BM_CLICK`, found by the app's PID), after the maintainer answered yes to an AskUserQuestion for exactly that. No mouse or keyboard input reached a real window, no folder was listed. The Realm consent card on the home page was not touched. |
| Machine | Windows 11 (build 26300), the maintainer's PC, WebView2. Observations only, no performance claim. |

## Verdicts

| Row | Verdict | One line |
|---|---|---|
| H1 Hybrid read, persona preset, bound folder | PASS | `folder_read` ran in a Hybrid conversation; the reply shows the file text as literal plain text. |
| H2 Hybrid `folder_write`: diff card, Allow once, Undo | PASS | Card showed the diff and "Undo available"; Allow once wrote the file; the run's Undo restored it. |
| H3 Deny writes nothing | PASS | Deny: file hash unchanged; the model got "Denied by the user: folder_write". |
| H4 secret-floor `.env` refused with the shared refusal text | PASS | A read and a write of `.env` were both refused with "Tool folder_read/folder_write is not allowed in this workspace.", no card, file unchanged. |

## What each row showed

### H1 (OBSERVED)

- The mock's request log shows the Hybrid request offered `folder_list`, `folder_read`, `folder_search`, `folder_write`, `folder_edit`, `folder_move` and `folder_delete` next to the workspace file tools; `persona` was true in that request's messages (the log line for the first send predates the persona field, the second send and every later one carry `"persona":true`, 10 of 12 requests; the first two requests, from before a mock restart that added the field, do not).
- The armed `folder_read` `{path: "notes.txt"}` ran: the tool step reads "folder_read ran notes.txt", and the tool result the model received held `SYNTH-NOTE-1 <b>bold?</b> **star** line one\nline two`.
- The assistant reply repeated that text. The DOM read of the reply text node (read live over CDP, no file kept) held `&lt;b&gt;bold?&lt;/b&gt;` (escaped, a text node), and the screenshot shows `<b>bold?</b> **star**` literally: no bold, no Markdown, no HTML element. This is the plain-text guarantee of MC-11881 on the running app.
- Not distinguished: the Markdown stars were not rendered, but that the screen would also stay plain with other inputs is what the jsdom guard test covers, not this row.

### H2 (OBSERVED)

- Armed `folder_write` `{path: "edit.txt", text: "NEW-CONTENT-B\nsecond line\n"}`. Before any click `edit.txt` still read `ORIGINAL-CONTENT-A`.
- The approval card text: "Allow this tool call? ... internal:folder Replace edit.txt 1 line added, 1 removed - ORIGINAL-CONTENT-A + NEW-CONTENT-B second line Undo available folder_write({...}) Allow once Deny". So the diff card, the "Undo available" line and the Allow once and Deny buttons are the same ones Utility shows.
- Allow once: `edit.txt` now read `NEW-CONTENT-B` / `second line`; the model got `{"path":"edit.txt","size":26,"created":false}`.
- The tool step "folder_write ran edit.txt" carried an Undo button (`data-testid="tool-step-undo"`); pressing it showed "Restored 1 of 1 file." and `edit.txt` read `ORIGINAL-CONTENT-A` / `second line` again (compared by reading the file; its hash was not taken at this point). No separate `folder-undo-panel` element was seen on this path: the restore ran straight from the step's Undo button and showed its status line. If the row meant the larger panel, that panel was not opened here.
- The audit row an Undo writes (MC-11920, mode `hybrid`) was NOT looked at in this run; the unit test `folderUndoEngine` is its only evidence.

### H3 (OBSERVED)

- Armed `folder_write` `{path: "edit.txt", text: "DENY-ME\n"}`. The card showed "Replace edit.txt 1 line added, 2 removed" and the Allow once and Deny buttons. Deny pressed.
- SHA-256 of `edit.txt` before the send and after the Deny are identical (`BFD34E73445E32138AD47B4C7F4C825C461D784260416E6F2E0944EF77AB3B34`). The model's tool result was `Denied by the user: folder_write`.

### H4 (OBSERVED)

- Armed `folder_read` `{path: ".env"}`: the tool result the model received was `Tool folder_read is not allowed in this workspace.`; no card appeared (no dialog or approval element in the DOM).
- Armed `folder_write` `{path: ".env", text: "OVERWRITE=1\n"}`: the tool result was `Tool folder_write is not allowed in this workspace.`; no card appeared.
- `.env` SHA-256 before and after is identical (`49226BE76AD91A0AF71992DF0F088705E61E12751A377B88753018F9A34A99CA`). The strings `SYNTH_FAKE_VALUE` and `not-a-real-key` occur in none of the mock's log lines (0 matches), so the file's content never reached the model endpoint.
- The tool step in the screenshot is labelled older_write blocked by safety rule .env, a UI-side label for the write.
- The text is the one the deny list and the secret floor share by design (`denyListedToolContent` in `toolLoop.ts`: it names no rule, class or path so a model cannot probe). This run did not separate the floor from a deny rule, because the workspace had no deny rules and no other cause for the refusal was configured; the floor is the only rule that applies to `.env` in an empty-deny workspace. INFERRED, not isolated by a control.

## Disclosures

- App settings changed in the sandbox profile for the run: the main Model was `Google Cloud Gemini Flash 3 Preview` and is now Custom API with the mock URL and request model above (not restored; the URL field and the preset persist). A workspace `Workspace` with folder label `ws` (the scratch folder) and the preset `H1H4 Persona preset` were created; one extra "Untitled task preset" click created the preset that was then edited. A root for the scratch folder was added to `.folder-roots.json`. The sandbox profile is synthetic-only; the maintainer or lane A may remove them.
- The folder picker needed one `WM_SETTEXT` and one `BM_CLICK`; it closed on the first attempt.
- A first mock log from before a restart lacks the `persona` field; the mock was restarted once (my own PID) to add it, and H1 was sent a second time so persona presence is evidenced.
- My CDP clicks used coordinates once in the model pickers (one click landed on a Cohere entry before the right one was clicked); no data effect beyond the model choice above.
- The desktop updater check and other native-side traffic were not observed (containment covers WebView traffic only).
- The scratch worktree, my app and mock processes were stopped and removed; the `target` build output and raw run files stay in `%TEMP%\risu-b715\h1h4\`.

## Not run

- Android (no folder on Android, MC-8009(11)); macOS and Linux (CI unit rows).
- Hybrid with a deny-rule workspace; a streamed Hybrid turn with folder tools (streaming was off, tools are sent only without streaming on this endpoint shape); changed-file cap; a second window or restart between write and Undo.
- The Hybrid audit row after an Undo (see H2).

## Reproducing

Scratch (not committed): `%TEMP%\risu-b715\h1h4\` (`build.ps1`, `scripts\mock.mjs`, `launch.mjs`, `lib.mjs`, `send.mjs`, `dlg.ps1`; `out\mock-final.jsonl`, `out\shots\`). The rows were driven by arming one tool call at the mock (`POST /__scenario {"tool":"folder_read","args":{"path":"notes.txt"}}`) and sending a Hybrid message through the page.
