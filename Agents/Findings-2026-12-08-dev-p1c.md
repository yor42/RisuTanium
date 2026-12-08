# Device batch P1c: phone 1 verdicts, 2026-12-08

Branch `claude/dev-p1c-1208`, base `bbe09474b` (origin/main with #1268 S5, the #1585 fence fix and #1590 plugin watchdog). Phone 1 only (Samsung Note 9 SM-N960N, `29f3cde9193f7ece`), synthetic data, Wi-Fi off. Raw per-run results: [Findings-2026-12-08-dev-p1c-raw.md](Findings-2026-12-08-dev-p1c-raw.md). Earlier batch: [Findings-2026-12-08-dev-p1b.md](Findings-2026-12-08-dev-p1b.md). Perf numbers are soft targets (MC-7895); correctness rows are binding. Each row is an observation by a device runner, checked by the orchestrator against the runner's result file; nothing here is a product decision. Where a runner or the orchestrator interprets, the text says so.

## Builds and lease

- Normal release build of `bbe09474b` (`build-apk.ps1 -Kind release`), test-key re-signed by `sign-install.ps1`: unsigned sha256 `A12CE49AE8CE030536FF366111B5F11D75756331E48294A8ED982CA7697E0994`. Installed signed build read back by the guard (`apk-readback`) as package `io.github.yor42.risutanium`, base sha256 `d44e5bb686f0050680ddedc7d768b0ef3504752f4ef5de8b7062aa82680eb918`. WebView 156.0.8078.47.
- Lease: pool `note9` held for the whole batch under one lease with renewals; end `net-status` read `wifi_enabled=off associated=no validated=no`; then one release (`workflow-device-reset.mjs end`: released, `needsReset` false). Phone 2 not touched; no Fold 7, no Tab S9.
- Phone left as: app installed, 10 plugins (P1C Stress, P1C Idle 01..09), main model setting Custom API at `http://127.0.0.1:6284/v1` with the synthetic key `sk-synthetic`, preset `synthpreset` on Custom API, two workspaces both named "Workspace", library servers Filesystem, LanTest, McpLoop, OtherAs, chat shell preview toggle OFF. No `adb reverse` open. This is test state to clear with `pm clear` before the next batch.
- Mock servers (synthetic, host side, outside the repo): `mcp-as.mjs` (MCP + OAuth AS with control endpoints; self-test 27 checks passed) and the repo's `mock-openai.mjs`.

## Row verdicts

| Row | Verdict | One line |
|---|---|---|
| B1 process model (#1583 row 1) | OBSERVED | The V3 plugin iframe is in the page's renderer; no extra process or CDP target |
| B2 3 s CPU loop frame gap (#1583 row 2) | OBSERVED | Host frame gap equals the loop length (about 3.0 s) |
| B3 200 MB then until-failure allocation (#1583 row 3) | OBSERVED | `until()` took the renderer to about 1.65 GB, it died, the app relaunched itself with the plugins reloaded |
| B4 cold start with 0/3/10 plugins (#1583 row 4) | OBSERVED | Time to ready flat across counts; "Loading plugins" visible about 45 ms (3) and 90 ms (10) |
| C1 slow-plugin toast on a 3 s loop (#1587) | NOT AS EXPECTED | No toast after 3.0 or 3.5 s loops (6 of 6 tries); toast after 4.0 and 5.0 s loops |
| C2 process model (#1587) | OBSERVED | Same as B1 |
| C3 app hidden 20 s shows no toast (#1587) | PASS | No toast on return, 3 s and 19 s after |
| A S5-U1 LAN address | PARTIAL | NO and the prompt wording as planned; the clear-text confirm did not follow YES |
| A S5-U2 secret field | PARTIAL | Masked, stored wrapped, no plaintext; no "Changed" label in the editor |
| A S5-U3 | NOT RUN | PC-only row (PLAN-S5 line 88: stdio consent, Ask again), not runnable on phone 1 |
| A S5-U4 remove used server | PASS | Dialog names the two workspaces; both show Missing afterwards |
| A D7 Android layout and run | FAIL on the notice, PASS on the layout | 411 CSS px wide, no horizontal scroll, 44 px controls; desktopOnly notice never shown |
| A D8a refresh | MIXED | invalid_grant half PASS; three refreshes per send instead of one; "down" shows no needs-sign-in |
| A D8b bearer and same/other origin | PASS | Bearer reaches /mcp; other-origin AS refused with no request to it |
| A D9b 307 token redirect | PASS on requests, notice not seen | Nothing reached the other origin; tokens kept; no notice shown |
| D #205 D3 | PASS (diagnostic) | |
| D #205 D5 | INCONCLUSIVE | No fling spanned two loads |
| D #205 D7 | NOT SATISFIABLE as defined | Precondition unreachable |
| E #372 slower import, TalkBack kept | NOT RUN | `file-chooser` exit 7 on the 60 MB card; no valid rep |
| P3a-e | NOT RUN | PC Windows only rows, skipped as briefed |

### B (#1583) plugin rows (runs A1, A1b, A2)

- **B1 process model.** `dumpsys webviewupdate` and ps: app pid plus one WebView sandboxed renderer (`com.google.android.webview:sandboxed_process0`); the identical process set with 0 and with 1 plugin. CDP `/json/list` and `Target.getTargets` show one page target in both cases, no iframe, worker or other target. The page target has a child frame `about:srcdoc` (sandbox `allow-scripts allow-modals allow-downloads`), so the V3 plugin runs in the same renderer as the host page. Verdict: observed.
- **B2 3 s CPU loop (run A1 and A1b).** Host frame gap max 3011 to 3015 ms for a 3000 ms loop (one gap above 50 ms plus the loop's own), 3508 ms for 3500 ms, 4015 ms for 4000 ms, 5005 ms for 5000 ms. The host page does stall for the whole loop. Observation only; the stall length equals the loop length.
- **B3 200 MB then until failure (A1 row 4, A2).** `__p1c.buf(200)` returned in 28 ms; `objs` calls added to a host heap of 52.7 MB; the sandbox renderer grew only about 42 MB PSS (the 200 MB ArrayBuffer was never written, so probably not resident; interpretation). `__p1c.until()` never returned: the sandbox renderer reached about 1.65 GB PSS in 10 s, held, then died 57 s after the call (CDP `Inspector.detached`, "Render process gone."). The app's RendererLoss handler logged `action=RELAUNCH`, the app process was killed and restarted by itself to Home; no notice or error page appeared in the screenshots viewed (not every screenshot was viewed). After recovery 10 plugin iframes were present and P1C Stress loaded; the same after a manual force-stop and relaunch. The library was empty before and after (no characters on this phone), so "no data change" is shown only for this empty state. No repair was done by hand.
- **B4 cold start (A1 row 5 for 0 plugins, A1b for 3, 10 and 11).** Medians below come from three `cold-start.ps1` runs each (default ready signal):

  | plugins | `am start -W` TotalTime | readyHost | fcp | settled PSS (app + sandbox) |
  |---|---|---|---|---|
  | 0 | about 207 ms | 2373 ms median | about 640 ms | about 339 MB |
  | 3 | 201 to 209 ms | 2380 to 2993 ms | 580 to 636 ms | about 343 MB |
  | 10 (cold10c) | 202 to 215 ms | 2007 to 2384 ms | about 610 ms | about 348 MB |
  | 11 (extra) | 199 to 211 ms | 2001 to 4290 ms | 596 to 632 ms | about 349 MB |

  A first 10-plugin cold run (cold10b) returned `verdict=fail` (relaunch force-stop window over 30 s) with no run recorded; not diagnosed, the same command was repeated once as cold10c and passed. The run measured 11 plugins as well as 10 because idle-10 was imported before the brief's count was noticed; it was removed through the UI and 10 re-measured. The runner's own poller read "Loading plugins" on screen for about 44 to 46 ms (3 plugins) and about 87 to 96 ms (10 and 11); Home first content about 230 to 350 ms after "Applying settings" (runner prose says 250 to 400; its table says 234 to 352; two poller runs lost their observer data, so n=3 at 3 plugins, 3 at 10, 2 at 11) (poller attached 0.6 to 1.1 s after `am start`). The 0-plugin "Loading plugins" time was not measured.

### C (#1587) watchdog rows

- **C1.** Toast key `pluginsPage.slowWarning` ("... is slow or not responding"). A1b table: loops of 3000 ms (three tries) and 3500 ms showed no visible toast in watch windows up to 85 s; a 4000 ms loop showed a toast 5.7 s after the loop started (after it returned); 5000 ms showed one 5.0 s after start. A second 5000 ms loop 20 s after the first, inside the 60 s cooldown, produced none in 70 s. So the expectation "a 3 s loop shows the toast" was not met in 6 of 6 tries (A1: two 3 s loops; A1b: three 3 s loops and one 3.5 s loop); with a 5 s heartbeat and 3 s slow threshold, whether a 3 s loop can be seen by a heartbeat that fires every 5 s is a design question for the maintainer, not decided here (interpretation). One unexplained second visible span in run f (observation).
- **C2 process model.** Same as B1; the watchdog does not add a process.
- **C3.** Home key, 20 s hidden (`document.hidden=true`), return through `am start` (same pid, no restart): no toast 3 s or 19 s after return. Caveat: no loop ran while hidden.

### A (#1268 S5) rows (runs B5, B5b, B5b try2)

All on release `bbe09474b`, setup through the UI: Settings > Chat Bot > Model = Custom API pointing at the mock, preset `synthpreset` changed to Custom API. The first try of the second run stopped on a `locate-css` exit 6 before any input and was redone as try2 with `scrollIntoView` before each locate.

- **S5-U1 LAN address: PARTIAL.** Server `LanTest` at `http://192.168.1.2/mcp`. Sign in showed "Let LanTest connect to 192.168.1.2 on your local network? Its requests, and any secrets saved for it, are sent to 192.168.1.2." NO closed the dialog and left the checkbox unchecked. YES checked "Local network access" and the app then showed "Sign-in to LanTest did not finish. Try again." The clear-text confirmation did not follow the accept (the unreachable host appears to fail the probe first; in D8b the clear-text prompt came after three discovery requests; interpretation). "Server logs nothing" is not observable with Wi-Fi off.
- **S5-U2 secret field: PARTIAL.** Editor field is `type=password`, empty value, placeholder "Saved", with Clear and Remove. Stored record: `key` empty, `keyWrapped` present (68), no plaintext. Typing a new value left the field masked; no "Changed" label exists in the editor (`en.ts` has "Changed" only as a workspace-section state label), which `PLAN-S5` expected. The last typed character is briefly visible (Android keyboard echo). Cancel left the stored value unchanged.
- **S5-U3: NOT RUN.** A PC row (PLAN-S5 line 88: decline stdio consent, "Ask again"); the first run recorded that it needs a desktop build. Not runnable on phone 1.
- **S5-U4 remove a server used by two workspaces: PASS.** Dialog: "Remove the server "OauthSrv" and its saved secrets? These workspaces use it and will show it as missing: Workspace / Workspace. This can't be undone." Both workspaces then showed `(unnamed) | Missing | This server is no longer in the library...`. Both workspaces are named "Workspace", so the dialog cannot tell them apart (observation).
- **D7 Android layout and run: layout PASS, notice FAIL.** The plan row is a 360 px layout; the device measured 411 (the 360 px case was not tested): innerWidth 411 CSS px (DPR 2.625), `scrollWidth` 411 = `clientWidth` (also with the library open); every button and input in the Servers section and library measured 44.0 px tall. Filesystem shows `Program (stdio)` and `Desktop app only` in the library card, but the add sheet does not show "Desktop app only" (PLAN-S5 expected it). A Utility send with Filesystem enabled produced the mock reply within about 1 s, no dialog, no "Ask again"; the text "Filesystem runs only in the desktop app." (`servers.desktopOnly`) appeared nowhere. Source read: `listWorkspaceServerTools` returns the notice and `utilityConversation.serverNotices` is assigned, but no non-test `.svelte` or other file under `src` reads `serverNotices` (6 grep hits, all in `utilityConversation.svelte.ts`). The notice is computed and never rendered; this is a source observation, not a verified cause.
- **D8b bearer and origins: PASS (tools/list inferred).** Same-origin AS: discovery, clear-text confirm, browser opened, paste of the failed redirect address, POST /register, /authorize, /token (with `resource` and `code_verifier`, no Authorization header), notice "Signed in to OauthSrv." A send then made three bearer `POST /mcp` before the OpenAI request (JSON-RPC method not in the log; three requests are consistent with initialize, initialized, tools/list, inferred). Whether the OpenAI request carried the `echo` tool is not in the mock log. Other-origin AS (`OtherAs`, AS on 6282): dialog "OtherAs named an address the app will not use (127.0.0.1:6282). Sign-in canceled."; the log shows only POST /mcp and the PRM GET, no request to 6282. Harness note: two early paste attempts failed on the runner's own element tagging, one on a stale client registration after a mock restart; they are not app behaviour and are marked superseded in the raw file.
- **D8a refresh: MIXED.** `token_mode=short` (2 s) and a 20 s lifetime both produced THREE `POST /token refresh_token` per send, each followed by a bearer `POST /mcp`, not the expected one; no dialog, no browser, row stayed `Enabled`. `invalid_grant`: one refresh, then `Enabled | Sign-in needed`, `oauth-refresh` slot cleared, `oauth` kept, client secret slot unchanged (PASS). `down` (mock drops the socket): one refresh, no `/mcp`, row shows `Enabled` and not `Sign-in needed`; everything kept, but the expected needs-sign-in state was not shown.
- **D9b 307 token redirect: PASS on requests.** One `POST /token` on the MCP origin; zero requests to 6283 (grep of the whole mock log); stored `oauth` and refresh slot unchanged; row stayed `Enabled`. The 307 itself is from the mock's source (the log carries no status). No notice text was shown (see the D7 source read).

### D (#205) rows (run C205, second pass)

First pass ran on the classic chat screen and showed no shell; rerun with Menu > Settings > Accessibility > "New chat screen (preview)" on (previous state absent, restored OFF afterwards). 600-message synthetic chat, DPR 2.625. D1 and D4 not rerun, as briefed.

- **D3 PASS (diagnostic).** A fling started 3000 px below the old top: the main thread stalled 291 ms during a load (mounted rows 31 to 46, `scrollHeight` 22009 to 25609, `scrollTop` 2393 to 3831); frame-integrated travel kept moving through the gap (about 2470 px from the old top at stall start, about 475 px after), no step back toward newer.
- **D5 INCONCLUSIVE.** CDP touch fling travel is capped near 7.5k px; each load adds 3.6k to 4.8k px and 15 rows; 9 flings produced at most one load, none spanned two loads. The mounted window capped at 100 rows. Frames after a stall kept decaying forward, no snap-back seen.
- **D7 not satisfiable as defined.** Three jumps (message 465, message 4, First message): the landing was 12.8k px below the window top (49 rows) or at the very first message where no older rows exist. A landing within a few hundred px of a window top with older rows left did not occur; scrubber and search jump routes not tried.

### E (#372) slower import with TalkBack kept: NOT RUN

Route chosen: guard `file-chooser` (CDP-fed file, no system picker, so no TalkBack unbind). TalkBack and focus on "Import Character" were confirmed by tbdriver first. Rep 1: `file-chooser` exit 7 ("NotReadableError: The requested file could not be read, typically due to permission problems"); the app then showed "Importing characters / d372-large.png" and "Couldn't import d372-large.png". Per the brief the runner stopped; no rep recorded, so no PASS or FAIL for #372. Cause not established: the card was 60,002,939 bytes pushed with `fixture-push.ps1` (device SHA verified); whether size or the pushed location causes the NotReadableError was not tried. Not tried: a smaller card, the app-files path, the system picker (the guard `pick` unbinds TalkBack, MC-9452).

## Incidents and disclosures

- A1: a failed `pick` (exit 3 no-match) set PICK-LOCK, and two stray coordinate taps went to the system picker; no visible effect, Back pressed once. The affected import was redone in A1b with one file pushed at a time and stop on any non-zero exit.
- A2: the runner deleted its own `pss.tsv` self-test (3 rows, quoted in the raw file; header row absent).
- A1: one pipe outside the allowed grep form. D (#372): a stray `adb reverse tcp:6271` was removed at once; nothing used it. B5b first try: one `KEYCODE_BACK` sent before the first screenshot, no observable change.
- Guard refusals: one exit 89 in the batch (danger zone) and the `locate-css` exits 2 and 6 described above; no other 9x exits in the later runs.
- Runner label verification: every verdict above was read back by the orchestrator from the runner's result file; the runners' own words were kept where they differ from the table.

## Leftovers (owed)

1. S5-U1 and S5-U2 partial (S5-U3 is a PC row). 2. #1587: the 3 s loop does not toast; the maintainer decides whether the 3 s expectation or the watchdog timing is wrong. 3. D7/D9b server notices (`serverNotices`) are not rendered anywhere; the add sheet lacks "Desktop app only". 4. D8a: three refreshes per send and no needs-sign-in on "down". 5. S5-U1: no clear-text confirm after the LAN accept (may depend on reachability). 6. #372 slower import and #205 D5, D7 remain open. 7. Phone 1 still carries the test state above; clear with `pm clear` first.
