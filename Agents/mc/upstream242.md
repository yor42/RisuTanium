### MC-16350 — #2919: the fork moves to Tauri 2.13.1 with tilde ranges, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, AskUserQuestion in the #2919 session). The fork moves from Tauri 2.12.7 to 2.13.1 now, in one port PR: Tauri, the CLI and the fs, dialog, http and shell plugins move together. Related: `MC-3294`, `MC-3293`, `MC-11040`.

**Why.** On Windows, tao 0.37.3 stops the app when a repaint re-enters (reports name an IME opened from a text field and a screen reader inspecting the window). The fix is only in tao 0.38, which Tauri 2.13 brings; the tao project declined to backport it. The crash was not reproduced here. No published Tauri advisory requires the move.

**What is not taken from upstream `95be68429`.** Its exact pins: `MC-3294` keeps tilde ranges, and `src/ts/tauriVersionParity.test.ts` enforces them.

**Checks named in the question.** The CI Linux and Android builds, a Windows build and a short Note 9 check (start, Back, video, import), before the PR is ready to merge.

### MC-16351 — #2919: desktop exports to Downloads replace the characters file names cannot hold, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, AskUserQuestion in the #2919 session). When a desktop export saves to Downloads, `\ / : * ? " < > |` and control characters in the file name become `_`, on Windows, macOS and Linux. The saved name can therefore differ from the preset's name.

**Why.** On Windows a colon sends the data into a hidden stream of a file that looks empty. Names such as `My preset: x` already do that; from reading the fs plugin's source, `GPT:creative` changes from a visible error to the same silent loss with 2.8.0. The other characters fail visibly before and after.

### MC-16352 — #2919: Linux deb and rpm media playback outside the asset scope is accepted, 2026-12-25

Kind: product ruling

Maintainer ruling (2026-12-25, AskUserQuestion in the #2919 session). On Linux deb and rpm installs, Tauri 2.13 plays `asset://` audio and video through a GStreamer plugin that ignores the asset scope, so a card can name any local file the user can read and the app plays it. This is accepted as a known limitation, named in the PR and in the next release notes. No follow-up issue.

**Limits of the evidence.** Tauri documents the behaviour (`AssetProtocolConfig::scope`). No way for a card to read or send the file's contents was found, but the plugin's own source was not read. The AppImage is not affected, because the fork does not set `bundleMediaFramework`.
