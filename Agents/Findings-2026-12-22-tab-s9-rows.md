# Tab S9 Ultra device rows (#2555), 2026-12-22

Session `claude/tabs9rows`. Maintainer approved this Tab S9 run on 2026-12-22 (MC-2776 per-run ask): scope file classes `install`, `am-start`, `tap`; the tablet holds no real data, a wipe was allowed. No MC ruling was made, so there is no `Agents/mc/tabs9rows.md`.

## Build and device identity

- Tablet: SM-X916N, serial R54WA00L3WH (read from `adb devices -l` before any command), Android 16 (`getprop ro.build.version.release` = 16 through the guard). Every call went through `adbg` with `--serial R54WA00L3WH` and the scope file. Fold 7 untouched.
- Source: `origin/main` at `5b561136d` (includes #2514 `<queries>` TTS_SERVICE), clean worktree apart from the generated Android files the build needs (two gitignored files copied in from the shared checkout; `AndroidManifest.xml` and `gradlew` show as modified in the worktree after the build and are not part of this PR).
- APK: `build-apk.ps1 -Kind debug`, sha256 `F12F90ED7201851E69080FAC96CE922D0117973FD7968D25923F0AA5A589FA02`. No sweep patch, no test CA. Build slot leased and released.
- First install failed `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (an older RisuTanium with another signature). The guard has no uninstall class for the Tab S9, so the maintainer uninstalled it by hand; the same install then succeeded (exit 0).

## Verdicts

| Row | Source | Verdict | Evidence |
|---|---|---|---|
| TTS D13 Android 11+ `<queries>` for `TTS_SERVICE` | #2514 | **PASS** (no absence control) | Android 16, debug build with the `<queries>` entry. Fresh profile, tapped through Utility > Manage presets > Assistants > New assistant > Voice > "Voices on this device" > Add connection (device voice) > Add voice. The device-voice select listed 15 voices: `en-US-language`, nine `en-us-x-*-local`, `ko-KR-language` and four `ko-kr-x-*-local`; the "no device voices" note (`manager-voices-prof-voice-none`) was absent. Those voices come from the native `TextToSpeech` init, so the host found an engine under package visibility. Not run: the same build without `<queries>` (would need a second build), so the row shows the entry is sufficient, not that it is necessary. `speechSynthesis` is `undefined` and `__risuTaniumHost` is an object, as on the phones |
| DV-16 job timing on Android 16 | #2305 | **OWED** | needs the native scheduled-run job with a mock server reachable and Wi-Fi/`svc` handling; Tab S9 gets no Wi-Fi window (MC-14171, #2437), `reverse` only to own ports, and no CDP-free way to read job timing (`dumpsys jobscheduler` is refused). Not attempted |
| DV-12 overnight idle | #2305 | **OWED** | not attempted: needs an unattended overnight run on the maintainer's personal tablet; not covered by this approval |
| Audible TTS (D3, D4, D5, D14 volume) | #2514 | **OWED** | the voice test needs a device voice chosen in a native `<select>` popup, which the restricted tap scope cannot operate (the popup is not in the DOM); no audio was played, so no listener was asked |

## Guard record

- Taps: each located by `locate-css` through CDP (exact selector and exact label, same read, under 5 s) and then `tap`. Ten refusals (exit 95/99) and one input lock, all before an input was sent: `pm path`/`getprop`/`am start` before I found the guard wants one quoted shell string; one stale locate (7.2 s); one off-screen locate (`element not fully inside the viewport`) which set the input lock, cleared by a successful locate after `scrollIntoView` in the page. No refused verb was worked around.
- `locate-css` and `cdp.mjs` exit nonzero on this Windows host with a libuv `UV_HANDLE_CLOSING` assertion after printing their result; the output was correct and the tap that followed was accepted, so the exit code was ignored.
- Screenshots (full frame, the tablet's own app only) were viewed from the run folder; no other app was opened or captured. No Wi-Fi, mobile data or Do Not Disturb setting was touched.
- Log: `%TEMP%\risu-tabs9rows\adb-commands.log`; scope file sha256 `c399b0df8b39b7de27b3be930e901497419be643fa41c2300fc26ec1df588b48`.

## State left on the tablet

- The test build (package `io.github.yor42.risutanium`, debug, above sha256) is still installed with a synthetic profile (one empty preset, one assistant, one device-voice connection). The guard cannot uninstall on the Tab S9 and `pm clear` is refused, so the maintainer can uninstall it by hand. CDP forward `tcp:6281` removed.

## Still owed (for #2555)

- #2305 DV-16 on Android 16, DV-12 overnight idle.
- #2514 audible confirmation (D3, D4, D5, D14 volume) and the no-`<queries>` absence control for D13.
