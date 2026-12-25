STATUS: 2 QUESTIONS FOR THE MAINTAINER (Q1 refined, Q2 new)

# #2919 grilling (MC-778)

## Summary

- Premise corrected: the Linux asset-scope bypass is not "Linux" as a whole. It applies to deb and rpm installs (and `tauri dev`). The AppImage gets the GStreamer plugin only with `bundle > linux > appimage > bundleMediaFramework`, which the fork does not set.
- It is also a new feature: per the Tauri changelog, `asset://` audio and video did not play on Linux before.
- Q1: the colon replacement is enough to stop the silent loss. It does not fix other export-name failures, which are visible errors.
- Source reading only. No build, test or app run.

Paths below: crates are under `.../up242/crates/`, repository files are in the `upstream242` worktree.

## Questions

### Q1. Should this PR stop desktop exports from losing files whose name contains a colon?

Evidence:
- 2.6.0 `SafeFilePath::from_str` treats any scheme longer than one letter as a URL, so `GPT:creative_preset.risup` errors today. 2.8.0 adds `&& !url.cannot_be_a_base()` (`tauri-plugin-fs-2.8.0/src/file_path.rs`), so it becomes a path.
- 2.8.0 `resolve_real_path` returns parent plus name for a missing file (`commands.rs`), and the capability allows `$DOWNLOAD/*`. So the write proceeds, to an NTFS alternate data stream on Windows. The plan's Python check supports the stream behaviour; the plugin path is read, not run.
- `hypaV3_export_<name>.json` is silent today already: `_` cannot appear in a URL scheme.
- `downloadFile` is the only desktop writer with `BaseDirectory.Download` found (grep of `src/ts` for `BaseDirectory` and `writeUserFile`).

Is the one-line replacement enough?
- Silent loss: yes. After it, no name reaching the plugin has a colon.
- URL-parsing names: yes. `file:`, `http:`, `ws:`, `ftp:` are special schemes, which stay URLs even on 2.8.0 and fail visibly. Removing the colon fixes them too. `a:/b` stays a URL the same way. A single-letter prefix (`A:b`) is a drive-relative path on Windows in both versions; the replacement also covers it.
- Not covered: `< > " | ? *` and control characters (Windows invalid-name error), `/` and `\` (read as a subfolder or outside the scope). By reading, these fail visibly before and after. They are not caused by the upgrade.
- The repository already has a full rule: `fileSafe` in `src/lib/Others/ParkedReplyPrompt.svelte` replaces `\ / : * ? " < > |` and control characters with `_`. Chat and persona exports strip the same punctuation.
- Platform detail: a colon is a legal name on Linux. A replacement in the whole desktop branch changes `My preset: x` to `My preset_ x` there and on macOS.

Options:
1. Include, apply the `fileSafe` character set to the name in `downloadFile`'s desktop branch, on all desktops (recommended). Same size as the colon line, also fixes the visible failures, and matches existing behaviour elsewhere. A plugin that passes a subfolder path to a save call would get a flat name instead; I did not check whether any does.
2. Include, colon only, as the plan proposes. Smallest change.
3. Not in this ticket, build later (scope cut, file an issue).
4. Never / not wanted.

Why the maintainer: it changes the name the user gets, and option 1 goes past what the upgrade itself causes (MC-091).

### Q2. Accept that on Linux deb/rpm, media elements can play any local file, outside the asset scope?

Evidence:
- `tauri-utils-2.11.1/src/config.rs`, `AssetProtocolConfig::scope` docs: "any file the user can read can be played". `tauri-2.13.1/src/app.rs` sets the plugin path only for Deb, Rpm, Pacman and dev builds, and allows the `asset` scheme in GStreamer.
- Chat markup keeps any `asset:` source on `audio`, `video`, `source`, `img` and `style` nodes (`keepLocalMediaSrcHook`, `src/ts/parser/parser.svelte.ts`). So card or message text can name an arbitrary local path in a media element.
- Practical reach, by reading: playback of a file whose path the author guesses. I found no route for card markup to read the bytes. The plugin's own source was not read (it is embedded in the bundler), so its cross-origin behaviour is UNCERTAIN. What V3 plugins can learn from such an element was not traced.
- No Maintainer-Context entry found on the asset scope for media. MC-3727 and MC-3729 narrowed desktop image reads to the store folders, so this goes the other way.
- No opt-out config found in the sources read. I did not check the bundler source for one.

Options:
1. Accept and name it in the PR and release notes as a known limitation, deb and rpm only (recommended). Exposure is playback only, and it brings working audio and video to those packages.
2. Accept for this PR and file a follow-up that limits card-authored `asset:` sources to the app data folder (not in this ticket, build later).
3. Block the upgrade's Linux packages until the reach is closed. No mechanism is known yet.

Why the maintainer: it widens what an enforced boundary allows. Security choices are always asked (MC-2744).

## Considered and settled

- Linux releases nobody has started: settled by MC-11972 (Linux hardware and packages are accepted known limits) and MC-16350 (CI Linux build is the named check). State in the PR that the GTK set changed and nothing was started.
- Linux audio and video now play in deb/rpm: an improvement; AppImage unchanged; enabling `bundleMediaFramework` is not part of this ticket.
- Header bytes U+0080 to U+00FF: sensible default, keep the browser behaviour. Characters above U+00FF are refused by `new Headers` in both versions. Note the route difference in the PR. The frozen-route UTF-8 claim is taken from the plan.
- Non-ASCII response headers no longer throw (http 2.8.3): improvement.
- HTTP status outside 200-599 is rejected (http 2.10): the page's `Response` constructor cannot hold such a status anyway, so no new outcome expected (reasoning, not run).
- Paths behind outward links are refused: security default; MC-3727 direction.
- Android Back and predictive animation: the fork's always-enabled callback stays in front, so no change expected; row N2.
- Android relaunch and `ActivityRequested`: no visible change expected; row N2.
- Android debug APKs gain `ACCESS_LOCAL_NETWORK` from the tauri library's debug manifest; release builds do not. No user-facing release change.
- Android build files: `gen/android` is tracked, so the CLI template's AGP and targetSdk changes do not apply (app stays minSdk 24, targetSdk 36).
- Windows repaint abort fix, tray CPU fix, tray and menu fixes: improvements.
- Windows NSIS installer changes (upgrade location, launcher errors): no product choice; an install-over-published-version run belongs to release testing.
- Window `dataDirectory` now honoured: the fork does not set it, so no data moves.
- macOS and Linux load `tauri://localhost/` with a trailing slash: same origin.
- Linux still uses GTK3 (gtk-sys 0.19, webkit2gtk 4.1); no new distro decision found.
- Predefined Linux menu edit items without libxdo: the fork uses no `libxdo` feature; nothing to choose.
- Lock size and rollback: no user-visible change.

## Note for the PR, not a question

MC-11003 dismissed the glib alert with "revisit when Tauri leaves gtk-rs 0.18". This PR does that (`glib-sys` 0.22 in the trial lock), so record the disposition.
