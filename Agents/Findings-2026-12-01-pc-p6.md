# Findings 2026-12-01: PC rows P6.2 and P6.3 of #1033 stage D (rerun)

Refs #1033. Observations only; the maintainer or lane A judges acceptance. Session "pc-p6-1202" (Sonnet), no MC entry needed. Reruns the two rows that `Agents/Findings-2026-12-01-pc-rows-1033d-1131m2.md` (P6) could not run cleanly.

## Setup

- **Build.** Release exe of `origin/main` 7514a61b9 (no edits), `tauri build --no-bundle` with `CARGO_TARGET_DIR` under `%TEMP%\risu-p6\target` (5 m 50 s), 77,254,656 B, sha256 prefix `881583509AFC5528`. The code path is `native_import_open_path` / `open_path_with` in `src-tauri/src/native_import.rs` (order: text rules, busy, `in_scope`, lstat, canonical re-check, app-root deny `refused-path: under app data`).
- **Driving.** CDP over WebView2 (`--remote-debugging-port=6440`, own port, checked free; `/json/version` answered `Edg/158.0.4370.45`), `invoke` through `window.__TAURI_INTERNALS__`. The native Windows file dialog was driven by window messages: find the visible `#32770` of the app PID, `WM_SETTEXT` into the filename Edit (control id 1148), `BM_CLICK` on the Open button (id 1). No OS keyboard or mouse input, no dialog item listing. The pick is the app's real restore flow (Welcome, Restore backup, two confirms, native dialog), not a plugin call from CDP.
- **Profile.** Sandbox profile (`%APPDATA%` and `%LOCALAPPDATA%` `io.github.yor42.risutanium`, created 2026-11-16 18:06) renamed aside to `*.p6-aside`, fresh profile for every run, fresh folders deleted at the end and originals renamed back (verified with `Test-Path`; creation time unchanged). Own PIDs only (46520 never ran, 46820, 47448, 42780; list in `%TEMP%\risu-p6\pids.txt`); the maintainer's `RisuAI.exe` (PID 50532) was not touched.
- **Fixtures (synthetic, `%TEMP%\risu-p6\fx`, removed at the end).** `small.bin` (334,987,396 B from `synth-bin-gen.mjs`, seed 1337), `junk.bin` (100,000 seeded random bytes), `p6probe.bin` (copy of `junk.bin` placed in the fresh `%APPDATA%\io.github.yor42.risutanium`).

## Deviations (read first)

1. **Network belt reduced.** The first launches with `--host-resolver-rules` in `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` made the app exit; the launch that worked carries only the closed proxy (`--proxy-server=http://127.0.0.1:9`, loopback bypass) and no resolver rules. One diagnostic launch (PID 55756, no belt, no CDP) ran 8 s on a fresh profile at the Welcome screen and was stopped; its profile was deleted.
2. **"Cancelled at the confirm" is not reachable on this path.** The Welcome restore has two YES/NO confirms before the dialog and, with these fixtures (a plain valid `.bin`, and a file that is no backup), none after the pick; content-dependent confirms exist in `backuplocal.ts` for other backups (the doc-verifier names three call sites), so a Cancel after a pick is not impossible, only not reached here. A valid `.bin` restores without a Cancel (the card says "This step can't be stopped midway"). A valid `small.bin` pick restores and the app then relaunches with a new PID, which clears the runtime scope (see P6.2 first attempt). For the control I picked a **non-backup file** instead: the restore rejects it ("not a restorable backup ... nothing was restored", no relaunch). That is a rejection, not a Cancel; the scope question is the same, and the job the restore opened was closed by the app itself (status `none` afterwards).
3. The page logs, screenshots and per-poll files were not kept; the observations below are the raw command outputs.

## P6.2 same-path before/after control

Path `%TEMP%\risu-p6\fx\junk.bin` (backslash form), same app instance throughout.

| Step | `native_import_open_path` / status |
|---|---|
| BEFORE the pick | `{"err":"refused-path: not in scope"}`; status `{"state":"none"}` |
| Pick through the real dialog (Welcome, Restore backup, YES, YES, `#32770` Edit + Open) | restore rejected the file ("Error ... not a backup ... nothing was restored ... current data unchanged"); no relaunch |
| AFTER the pick, same path | `{"ok":{"job":"10099d03fadfe32f","size":100000}}`; status `state:"opened"`, `size:100000`, `planned:0`, `bytes:0`, `failure:null` |
| `native_import_close` with that job | `{"ok":null}` |
| Status after close | `{"state":"none"}` |

Result against the stage's expectation (job after a pick, closed at once, status `none`): **matches**, with the before/after control now a measurement on one path. Observation beyond the row: the first attempt used `small.bin` through a **valid** restore; the restore finished, the app relaunched with a new PID, and `open_path` on the same path then returned `refused-path: not in scope` again, i.e. in this run a dialog pick's scope did not survive the relaunch (the runtime scope also grows from launch files, `lib.rs`; not exercised here) (the first session's "job after pick" on `small.bin` was before the relaunch). Not judged here.

## P6.3 app-root deny after a scope-allowing pick

Both files picked through the same real dialog flow, then `open_path`:

| Path | BEFORE the pick | AFTER the pick | Status after |
|---|---|---|---|
| `%APPDATA%\io.github.yor42.risutanium\p6probe.bin` (app data root) | `refused-path: not in scope` | `refused-path: under app data` | `none` |
| `%LOCALAPPDATA%\io.github.yor42.risutanium\EBWebView\Local State` (local data root) | `refused-path: not in scope` | `refused-path: under app data` | `none` |

The refusal changes from "not in scope" to "under app data" across the pick, so the pick scoped the file and the app-root deny then refused it. The restore flow on `Local State` showed "The file could not be read. Nothing was imported." (the page content was not read or printed by me). Result against the expectation (refused after a pick, reason not "not in scope"): **matches** for both roots.

## Cleanup

Profile restored, fixtures deleted by exact path, own PIDs stopped. Scratch build under `%TEMP%\risu-p6` removed after this file was written.

## Verification

Fresh doc-verifier pass (dispatch pc-p6-1202-dv3, report outside the repo): 6 source-checkable claims, 4 verified, 2 overstated; both wordings corrected above. Runtime observations are the live-run outputs and were not re-run by the verifier.

