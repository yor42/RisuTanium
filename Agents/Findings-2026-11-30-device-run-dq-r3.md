# Device run DQ-R3 findings (2026-11-30)

Judgment of the DQ-R3 observations (brief `Agents/device-briefs/dq-r3-emotion-992.md`, rows A to F, plus the owed rows G, H, I) against each issue's own acceptance. Nothing is closed here; lane A closes with the maintainer's approval. Refs #992, refs #1054, refs #1046, refs #1036.

## Evidence

- Build APK-N2: NORMAL release build of `origin/main` `4af90371145fdfe87e90eeca52b9ad0a5a3c7ea4` (contains #1007, #1051 `4ea4b2b25`, #1057 `16b9067a7`, #1058 `6f48448b8`). Build result `commit.head` equals that, `dirty=false`. The scratch worktree `.claude/worktrees/dq-r3-build` showed tracked `AndroidManifest.xml` and `gradlew` as modified by line endings only; `git diff --ignore-cr-at-eol` was empty (`%TEMP%\risu-dq\apk-n2\git-status.txt`, `git-diff.txt`). The gitignored generated Android files (`generated/` and `proguard-tauri.pro`) were copied in from the main checkout; no source file was copied. Built under the `android-build` lease, released before the phone lease. The worktree is left for lane A.
- Unsigned sha256 `45BC6E3B08236D928B904A6BB5CA2F62F1614A5162DEC68D58CCE05DA03F197E`; test-key signed (`sign-install.ps1`) sha256 `E668B528D46846A0D70E314E30AB8DD85FC85F95B26F1908FD0BC83DBF964742`, test certificate `69c387cd...29aaf`. Helper `start` readback of the device `base.apk`: `match=yes`. Pinned under `%TEMP%\risu-dq\apk-n2\` (`sign\signed.apk`, `APK-N2-record.md`).
- Phone: Note 9 phone 2 (serial `2ac80128013f7ece`, model `SM-N960N`, Exynos 9810, Android 10), WebView Chrome 156.0.8078.47, CSS viewport 411 x 773, dpr 2.625. Lease `dq-r3-device`; helper `start` and `end` both printed `status ok` (this session's controller output; `end` printed `released`, `needsReset false`, no helpers removed). `net-status` `wifi_enabled=off associated=no validated=no` at start, at the end of the runner's work and after it (this session's reading); `reverse --list` empty at start and end; forward and reverse removed; pushed PNGs removed by exact name; `pm clear` ran once before the profile set-up. The signing step's own `result.json` records `dirty=true` for its checkout; the build result (`dirty=false`) and the empty `git diff --ignore-cr-at-eol` are the source-state evidence. Battery 32.0 C at start and end (runner result file; the guard log holds the calls without output).
- Raw observations: `%TEMP%\risu-dqr3dev\dqr3-result.md`, screenshots, `events.jsonl`, guard log `adb-commands.log`. Numbers below are copied from it.
- Routing: one device-runner dispatch on the `devicePrimary` sonnet route (`dq-r3-run1`) with a written ruling that the Note 9 profile is full control through the guard. Profile built in the page over CDP (character "Emo Test", four synthetic 64 x 64 PNGs neutral/joy/anger/sad, an OpenRouter connection with a made-up key; no key text was written to a result file).
- Hardware class for every number: Note 9, Exynos 9810, Android 10.

## Key-notice reading from PR #1007 (before the run)

The brief and lane A's handoff name an "unreviewed key-notice behaviour change from #1007"; the PR text does not state it. Reading the diff (`src/ts/process/index.svelte.ts`, `src/ts/process/emotionDecision.ts`), the observable key-related behaviour is this, recorded as an observation and not as a verdict:
- A blank or missing OpenRouter key (`noKey`) and an unreadable or unresolvable key (`keyStop`) raise a notice through the send path's `throwError`, the same function a failed chat reply uses. `throwError` first calls `noteUnitFailure(abortSignal)`, so a missing emotion key marks the unit as failed even though the reply itself succeeded, and with the inline-error setting on the notice is written into the chat message as a `risuerror` block rather than an alert.
- The notice is deduplicated per failure class in a module-level set, so once per class until the page reloads (an app relaunch resets it).
- Per outcome: timeout, no-pick (refusal or a label outside the set) and Stop give no notice; HTTP status N gives one notice per status; a thrown fetch gives one `(-)` notice (see row B for the status the offline case produced).
Whether `noteUnitFailure` on a successful reply is intended is not stated in the PR; undecided here.

## DQ-R3-A success path (control)

Observed (shim mode "fulfil", label joy): one decision request, started 1.19 s after the Send click; request body model `microsoft/microsoft-decision-1.1`, POST, Authorization header present, four labels. Displayed image changed neutral to joy (`A-before.png`, `A-after.png`), no notice.

Judgment: the success path behaves as #992 describes. Limits below (interception layer, warn count).

## DQ-R3-B offline

Observed (shim mode "fail", app relaunched before the row): message 1 made one decision request, the image stayed neutral and one alert notice read "The emotion decision request failed (400); the image was not changed." Message 2 made one request, no second notice, image neutral. The app maps a thrown fetch to status 400, so offline appears as a status failure, not the `(-)` class.

Judgment: one request per message (no second paid call), image unchanged, one notice per kind per session: met. The failure was injected at the page IPC layer, not by a native network error, so the Android HTTP plugin's own offline error path is not exercised (the single real native attempt is the superseded A1 below, which failed offline and showed the same "(400)" notice).

## DQ-R3-C timeout and Stop

Observed (mode "hold"): message 1, `fetch_cancel` issued 7.99 s after the request start; no notice, image neutral; the send button was restored by about 16 s. The reply end is approximated by the request start. Message 2: Stop pressed 3.07 s after the request was sent; the cancel followed 8.8 ms after the click; no notice, image neutral.

Judgment: the 8 s request bound and an immediate Stop abort are as #992 states; no notice for either. The 2 s grace was not reached. The native request abort (the plugin cancelling a live request) was not exercised: only the app's cancel call was observed.

## DQ-R3-D background during the call

Observed (mode "hold", no reload): Home key right after the request; `visibilitychange` hidden at 193972 ms and visible at 212303 ms (page clock); the app's cancel fired 7.99 s after the request start while the page was hidden, so the request was not left pending; no notice, image neutral; the CDP session survived; relaunch `am start -W` HOT, 80 ms.

Judgment: backgrounding for 12 s does not stop the app's timers; the call was aborted at the bound. Whether Android freezes the page for longer backgrounding is not tested.

## DQ-R3-E keyless connection

Observed: key removed through the app's own Connections UI; message 1 made 0 decision requests and showed one notice ("No OpenRouter key is set, so emotion images cannot use the decision method. Add an OpenRouter connection key in the connection settings."); message 2 in the same session showed no second notice and made 0 requests. A made-up key was restored through the UI afterwards.

Judgment: no request, one notice, none repeated: met.

## DQ-R3-F end

Interceptors, forward `tcp:6310`, reverse `tcp:6311` removed; `reverse --list` and `forward --list` empty; `net-status` Wi-Fi off. Helper `end` run by this session after the runner's hand-back (controller output: `released`).

## Limits and incidents for DQ-R3

- Interception layer (deviation): on this Android build the decision request leaves through `globalFetch`, then `@tauri-apps/plugin-http`, then `window.ipc.postMessage`. It never appears as a page Fetch or Network event, so the brief's CDP `Fetch.requestPaused` route could not see it. The runner wrapped `window.ipc.postMessage` with a page shim (fulfil, hold, fail), with CDP `Fetch` on `*openrouter.ai*` kept as a second layer. The shim is part of the evidence and the exercised path is the app's JS up to the IPC call.
- Incident (A1): the first shim patch did not stick (`__TAURI_INTERNALS__.invoke` is non-writable), so one decision request reached the real native HTTP plugin. Wi-Fi was off, the request failed offline, the key was a made-up string, and nothing left the phone. The attempt is marked superseded; A2 to A5 were also superseded by shim bugs (a shim reinstall bug broke all IPC, forced an app relaunch with the DB state persisting, and lost message A4). The brief's rule "an unconfirmed interceptor is a stop" was not met at that point; the runner recorded and continued.
- `console.warn`: the app emitted no warnings in any row (count 0), and the strings "The emotion decision failed" and "gave no image change" are absent from the loaded production chunks. The "console.warn each time" claim of #992 therefore cannot be observed on a release build; the cause was not traced here (the source still contains the `console.warn` calls).
- Owed items of #992 still open: native request abort, a native offline error, a timeout through the native plugin, a background longer than 12 s.

## DQ-R3-G (#1054) Home "+" under Light, Default, Dark

Observed (Home Simple list, one character, `button[aria-label="Add Character"]` 56 x 56):

| theme | button color | background | svg stroke / path stroke | screenshot |
|---|---|---|---|---|
| Default | rgb(238, 240, 255) | rgb(111, 127, 200) | rgb(238, 240, 255) | `G-default0.png` |
| Light | rgb(15, 23, 42) | rgb(15, 23, 42) | rgb(255, 255, 255) | `G-light.png` |
| Dark | rgb(245, 245, 245) | rgb(82, 82, 82) | rgb(245, 245, 245) | `G-dark.png` |
| Default (restored) | rgb(238, 240, 255) | rgb(111, 127, 200) | rgb(238, 240, 255) | `G-default.png` |

Root `--color-home-on-edge` reads #eef0ff, #ffffff, #f5f5f5. Judgment against #1054 (Light glyph readable at 3:1 or more; Default and Dark unchanged): met on the computed values only. A white glyph (stroke rgb(255, 255, 255)) on rgb(15, 23, 42) is about 17:1, and Default and Dark equal the DQ-R1 values. The visual part of the acceptance is not shown: with a one-character list the FAB rect was at y 758 in a 773 px viewport, and the Light screenshot viewed by this session (G-light.png) shows only the top edge of the disc at the bottom of the frame, with no glyph in view. A capture with the FAB fully in view (scroll or a longer list) would close that; not run.

## DQ-R3-H (#1046) Sidebar menu buttons under Scratch White

Observed: `(hover: hover)` and `(any-hover: hover)` both false. Only one `hover:bg-borderc` sidebar button was present in the DOM with the sidebar open in a chat: the Menu toggle (aria-label Menu, 56 x 32 at x12 y8), carrying the attribute `data-risu-hover-on-borderc` and not the class `risu-hover-on-borderc`; the second (bottom) toggle was not rendered in this state. Idle color rgb(255, 255, 255) on rgb(92, 96, 104). With a CDP `touchStart` held: same colors, `:hover` and `:active` false. With a real `input motionevent DOWN` (then MOVE and UP outside the button, no action fired): `:hover` and `:active` true, colors unchanged; both false after release. Screenshots `H-menu-idle.png`, `H-menu-held-cdp.png`, `H-menu-held-real.png`.

Judgment against #1046 (the sidebar buttons get on-borderc hover text without changing the pinned class lists): the attribute hook is present on the toggle and, on a touch phone with the hover gate false, no hover text or fill appears, consistent with the gate. The look under a real pointer is a PC check. The second sidebar button (bottom toggle) was not rendered, so it was not measured (undecided).

## DQ-R3-I (#1036) preset rows

Method: synthetic presets built in the page (`DBState.db.botPresets`, via the `database.svelte-*.js` chunk), preset switch and "new preset" through the app's own Presets modal, the OpenRouter list edit through Settings > Chat Bot > Parameters > OpenRouter Settings.

Part 1 (observed): stored before, P1 `{order [ProvA1, ProvA2], only [ProvB1], ignore [ProvC1]}`, P2 `{order [ProvX1], only [ProvY1, ProvY2], ignore []}`, P0 empty. After UI switch to P1, "Add" (a fourth, empty "New Preset"), UI switch to P2 and one Add press in P2's provider order (working order `[ProvX1, ""]`), stored P2 order became `[ProvX1, ""]` within 1 s and stayed after 12 s; P0, P1 and the new preset were unchanged; switching back to P1 left P1 and P2 as above. Judgment: the other preset's list is unchanged by an edit made after the switch and "new preset": met; the edited preset receives the edit through the slot sync, as the PR states.

Part 2 (observed): the brief's key `mirostat` does not exist; the keys are `cfg_scale`, `mirostat_tau`, `mirostat_lr`. A NovelAI-type preset "P3 NAI (test)" was built with 13 stored NAISettings keys (those three removed). After UI switch to it: stored 13 keys right after and after a 12 s wait (working settings showed 16 keys). After switching away to P1, 2 s later, the stored P3 had 16 keys (`cfg_scale` 1, `mirostat_tau` 0, `mirostat_lr` 1 added).
Judgment: while the preset is the target and idle, its stored keys are unchanged (met). On leaving it, the slot sync writes the working defaults into it, so the stored preset gains the three keys. Whether that is the intended slot sync (a working value reaching the active preset at the next save) or a change to an unedited preset is not decided here; the PR text names only container edits reaching the active slot. For lane A and the maintainer.

## Summary

- Observed as the owning PRs describe: #992 success, offline, timeout, Stop, background and keyless rows (app-side behaviour), #1054 Light, Default and Dark computed values (no screenshot with the glyph in view), #1036 part 1.
- Undecided or open: native request abort and native offline path (not exercised); `console.warn` not observable in the release bundle; whether the key notice's `noteUnitFailure` on a successful reply is intended; the second sidebar button of #1046 not rendered; #1036 part 2 (stored NAI preset gains `cfg_scale`, `mirostat_tau`, `mirostat_lr` on switching away).
- Incident: A1 real-plugin decision attempt with Wi-Fi off and a made-up key (superseded; nothing left the phone).



