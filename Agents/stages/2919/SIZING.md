# #2919 sizing: Tauri 2.12.7 to 2.13.1 (upstream 95be68429), prepared 2026-12-25

Tier 2 (Tauri platform, the crate that enforces the fs scope, build inputs). Base: `origin/main` `66924a127`. Crate sources of both sides are unpacked in `%TEMP%\risu-b715\up242\crates`, changelogs in `%TEMP%\risu-b715\up242\*.md`, a resolved trial manifest and lock in `%TEMP%\risu-b715\up242\resolve`. Labels: SOURCE = read in source, CHANGELOG = read in the changelog only, UNTESTED = no build or run yet.

## Triage of upstream `c5c6aa550..d7eba8929`

| Commit | Proposed disposition |
|---|---|
| `95be68429` raise and exact-pin the Tauri JS and Rust packages | PORTED in part: the versions, not the exact pins. MC-3294 keeps tilde ranges, enforced by `src/ts/tauriVersionParity.test.ts`. |
| `d7eba8929` version 2026.12.242 | SKIPPED, suffix only, in the later `-s ours` PR. |

## Decision

Maintainer, 2026-12-25 (AskUserQuestion): move to 2.13.1 now, in one port PR: Tauri, CLI, fs, dialog, http and shell together, tilde ranges kept. Checks named in the question: the CI Linux and Android builds, a Windows build, and a short Note 9 check (start, Back, video, import) before the PR is ready to merge.

## Why

- Windows abort. tao 0.37.3 has `assert!(flush_paint_messages(None, ..))` in `thread_event_target_callback` (SOURCE); 0.38.0 replaces it with a warning (SOURCE). Reports: tao #1410 (an IME opened by focusing a text field), #1469 (a UI Automation client; backport declined). Not reproduced here. A title search of the fork's issues found no report.
- tao 0.38.0 also sends a user event to its channel before posting the window message, and drains with `try_recv` (SOURCE).
- tray-icon 0.27.0 stops a timer that kept running after the pointer left the icon on Windows (CHANGELOG). The fork has a tray icon.
- No published Tauri advisory requires the move: the newest, GHSA-w28w-mhc8-qvjv, is fixed in 2.11.6.

## Target versions

| Package | From (npm / lock) | To |
|---|---|---|
| tauri, `@tauri-apps/api` | 2.12.1 / 2.12.7 | `~2.13.1`, npm 2.13.0 (newest api) |
| tauri-build; `@tauri-apps/cli` | 2.7.6; 2.12.5 | 2.8.1; 2.13.1 |
| plugin fs | 2.6.0 / 2.6.0 | 2.8.0 |
| plugin dialog | 2.8.1 / 2.8.1 | 2.9.0 |
| plugin http | 2.8.0 / 2.8.1 | 2.10.0 |
| plugin shell | 2.4.0 / 2.4.1 | 2.6.0 |
| wry floor | 0.57.1 / 0.57.4 | 0.58.2 (raising the floor is optional; tauri selects it) |
| os, process, updater, deep-link, global-shortcut, single-instance, opener | unchanged | their crates ask for tauri `2.12` (caret), so 2.13.1 satisfies them (SOURCE) |

fs and dialog are forced on Linux: dialog 2.8.1 brings gtk-sys 0.18 through rfd, tauri 2.13 brings 0.19, and only one crate may link gtk. The trial resolve changes 108 package names in the lock, with every exact pin of `Cargo.toml` (`ring`, `miniz_oxide`, `jni`, `zeroize`, `crc32fast`) satisfied. It was a full re-resolve from the tracked lock; check that no unrelated crate moved. All npm targets are older than pnpm's `minimumReleaseAge` (3 days).

## What the fork touches

1. **HTTP User-Agent copy.** `globalApi.svelte.ts` `pluginDefaultUserAgent` is `tauri-plugin-http/2.8.0` and says to re-check it on each update. The plugin sends its own crate version (SOURCE: `CARGO_PKG_VERSION`), so the copy is already wrong today (lock 2.8.1). `globalApi.frozenReply.svelte.test.ts` pins the literal. A test that ties the literal to the version in `Cargo.lock` would stop the drift.
2. **IPC reply path.** `src-tauri/src/lib.rs` (`read_range_text`) and `src/ts/storage/tauriByteTransport.ts` rely on string replies arriving by script evaluation in a frozen page, "as of Tauri 2.12.1", re-check on update. `ipc/protocol.rs` and `ipc/channel.rs` are byte-identical between 2.12.7 and 2.13.1 (SOURCE, `diff`). 2.12.1 to 2.12.7 was not compared.
3. **fs scope.** fs 2.7.0 resolves symlinks in the ancestors of a path that does not exist yet and applies denies to both the given and the real path; an unresolvable path is refused. Question to settle: can a missing file inside the scope now answer "forbidden path" instead of `(os error 2)`? Storage code separates the two (`tauriByteTransport.ts`, `appFs.ts`). Tauri's scope adds a canonicalised copy of each pattern (SOURCE `scope/fs.rs`), so it should not; Windows canonical paths start with `\\?\`.
4. **Android gate.** `fs_guard.rs` `android_verdict` branches on `SafeFilePath::from_str`. From 2.7.1, a URL that cannot be a base (`content:x`, `notes:a`) parses as a path, so a listing with such a string now reaches the plugin and its scope instead of being refused by the gate. The gate already refuses every `open` option but `read`, so the 2.7.0 `customFlags` fix changes nothing here.
5. **HTTP plugin.** `fetchWithTauri` is the only page caller. 2.9 moves the body to a raw IPC payload and the options to a header; 2.10 cancels a page's requests on navigation and rejects statuses outside 200-599. Request header values are now sent as single bytes for characters up to U+00FF.
6. **Shell plugin.** `kill` is now async and waits for the child to exit. Used by `stdioSpawn.ts`.
7. **Android back.** Tauri's own callback is now enabled only while the WebView can go back or a listener exists. `MainActivity` puts its own always-enabled callback in front and falls through to it; reading both versions gives the same result (SOURCE, UNTESTED).
8. **Android relaunch.** tao 0.38.0 emits `ActivityRequested` for a system-created activity in a live process and no longer gives a claimed activity to a new window. The fork does not handle the event. `MainActivity` notes that the keep-alive service never outlives its activity. Not traced further.
9. **wry Kotlin.** `RustWebViewClient` gains a custom-protocol-host guard that does nothing with an empty host set (SOURCE). `RendererLossClient` in the fork wraps the client; check it still forwards what the new code needs (`onPageStarted`, `doUpdateVisitedHistory`, `onPageFinished`).
10. **Linux.** Bundles gain a GStreamer plugin for `asset://` that ignores the asset scope (CHANGELOG). The desktop asset scope is already the whole app data directory, so this widens reads to other local files the page names in a media element.
11. **Workflows.** `libxdo-dev` is no longer needed; removing it is optional and out of scope. `ci.yml` is protected and needs no change. `desktop-test-build.yml` and `android-build.yml` are dispatchable.

## Not in scope

Exact pins, the new 2.13 features, the `-s ours` merge, `appSubVer` and `Agents/Upstream-Merges.md` (next PR).
