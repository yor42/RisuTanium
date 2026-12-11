# #372 TalkBack: focus does not move to Cancel after the import pick, repro and re-plan

Date 2026-12-11. Ticket session for #372 (follow-up of #307, PR #344). Docs only: no application code changed.

## What was run (Phase 1)

- Phone: Note 9 phone 2, serial `2ac80128013f7ece` (SM-N960N, Android 10), through lease `r372-n9b` and the device-runner role; synthetic data, Wi-Fi off, `pm clear` at start and end (reset helper `start`/`end`, baseline equal, clean). TalkBack = Samsung Voice Assistant driven by tbdriver (`Agents/Tools/tbdriver`), capture TTS.
- Build: release APK of origin/main `23bb2f597` (test-signed, SHA-256 `C77004CAB3E9AAD6EDA001F41EFDB53F32FB4BA24CFE54AC81F46125121F6FE1`), WebView Chrome 156.0.8078.47. App language English on this run.
- Flow: Home empty hero "Import character", two synthetic `.json` cards picked => the preflight sheet "Import 2 files / 0.0 MiB in total / Cancel, Import" (it asks only for 2 or more files, `composeImportPreflight`). The "Restore a backup" flow has no preflight sheet (run 1 on phone 1 imported the fixture at once; no Cancel to test).
- File pick: **CDP file chooser, not the native picker.** Maintainer ruling 2026-12-11 (AskUserQuestion), for this run and this synthetic fixture only (MC-10490). The page therefore gets its `change` event without a window-focus return, so this run cannot say whether the real picker's window return changes anything.
- Measurement (no focus movement in the measured window): `tb.mjs focus` every ~0.85 s for 15 s from the attach (first sample 8 to 22 ms after it), plus the speech and event stream, plus DOM `activeElement`; then one `tb next` as a control; Cancel tapped by CDP (Import never tapped).

## Results (3 repetitions, same session, no TalkBack restart between them)

| Rep | a11y focus after attach | input focus | Spoken since attach | Cancel focus event |
|---|---|---|---|---|
| 1 | **null for all 18 samples (15 s)** | Cancel from ~860 ms (Import-character button before that); DOM `activeElement` Cancel | "Import 2 files. 0.0 MiB in total, status" only | none: no `VIEW_FOCUSED`, no `VIEW_ACCESSIBILITY_FOCUSED` (events: content/window changes only) |
| 2 | Cancel from 13 ms (a11yFocused true), held 15 s | Cancel | "Cancel, Button", then the sheet text | `VIEW_FOCUSED` + `VIEW_ACCESSIBILITY_FOCUSED` on Cancel |
| 3 | Cancel from 8 ms, held | Cancel | the sheet text ("Cancel, Button" absent; its event list started 315 ms after attach) | not captured (event list started late) |

Control `tb next` after the loop: rep 1 went to the WebView node ("Webview", "RisuTanium"), reps 2 and 3 to Import.

So the miss reproduces (1 of 3), with DOM focus on Cancel and the headline and size announced, which is the #372 symptom. Evidence is `adb-commands.log`, `rep-1..3.log`, `result2.md` under `%TEMP%\risu-b715\372\` (not durable); the table above is the durable record.

**Confound, read before reasoning from the table.** Rep 1 started with no accessibility focus on the page, as far as the samples show: a11y was null at 22 ms and the "Import character" button showed `a11yFocused false`; the TalkBack session had been started minutes earlier and, as far as the run record says, nothing had been explored (inferred, not logged). Reps 2 and 3 were not sampled before the attach, so that they began with a11y focus on the WebView node (left there by the rep-1 control swipe) is an inference; the app state was recreated between reps, so it is not even certain that focus survived. The data fits two readings that this run cannot separate: (a) TalkBack moves a11y focus on an input-focus event only when it already holds a11y focus in that window, and rep 1 missed for that reason; (b) a 1-in-3 flake that has nothing to do with prior focus. Chromium emitted no focus event at all in rep 1 (its event list holds only content and window changes), which fits (a) or a tree that was not yet being queried. Reading (a) also means the miss does not depend on the picker, and the 600 ms settle can never fix it.

## Mechanism in the code (Phase 2 reading)

- `PatternDialog.svelte` effect: `initial.focus()` at open; then `afterFrameSettle` (frame + `PICK_REFOCUS_SETTLE_MS` 600 ms after a pick) does one `blur()`/`focus()` of the same control when focus has not moved, and writes the opening text into the status region (`spoken`). `takePickReturn()` marks only picks that returned files, within 1000 ms.
- Observed in rep 1: that status text was spoken (the live region works), no `VIEW_FOCUSED` event and no a11y focus followed. Whether the blur/focus refocus ran at all in these reps is not evidenced: it runs only when `takePickReturn()` is true, which needs `markPickReturned()` from the `change` handler within 1000 ms of the sheet opening, and no log shows that on the CDP-chooser path. Treat the CDP reps as a test of the initial `focus()` and the status text, not of the refocus. Nothing in the web layer can read or set accessibility focus; DOM `focus()` is the only lever, and it is what failed.

## Candidates (none implemented)

1. **Announce only (already shipped).** The headline and size are spoken through the status region in every rep. Gap: a11y focus stays where it was, so the next swipe starts from the wrong place (rep 1 control went to the WebView node, not Import).
2. **Re-focus on the real window-focus event** (`window` `focus`/`visibilitychange` instead of a timer): cheap and testable in jsdom, but reading (a) predicts it does not help in rep 1's situation, since the window already has focus there. Only worth it if the next experiment shows the miss depends on the picker return.
3. **A web-layer nudge** that forces Chromium to emit a focus event: move DOM focus to another focusable node and back, or toggle `aria-hidden`/`role` on the sheet once the window is stable. Unproven; testable on the device in minutes by injecting it through CDP into a rep-1-like state, with no APK rebuild.
4. **Native bridge (Tier 2):** a Tauri/Android call that asks the WebView's accessibility node provider to place accessibility focus on a node. The only mechanism that sets a11y focus directly; it touches the shared Android layer and is a maintainer choice (ruling 2026-11-28: announce-only, Tier 2 bridge, or park).

## Not done, and why

No fix and no closing keyword: the miss reproduced only once, confounded, and with a CDP pick. A fix needs a deterministic repro first. Per the ruling, no code was written.

## Next experiment (owed before any fix)

1. Deterministic repro: restart the TalkBack session (`session.ps1 off`, `on`) before each rep so a11y focus starts null; 4 reps. If every rep misses, reading (a) holds; if they split, reading (b).
2. With reading (a): inject candidate 3 through CDP in the missed state and see whether a11y focus lands on Cancel (at least 2 of 2). If one works, the fix is Tier 1 in `PatternDialog.svelte` plus a jsdom guard; if none works, ask the maintainer to choose between announce-only, the Tier 2 bridge and parking.
3. One run with the **native picker** by the maintainer's hand to confirm the picker return adds nothing (needs the maintainer at the phone; the CDP ruling does not cover it).
