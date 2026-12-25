STATUS: PLAN READY

# #2919 port PR: Tauri 2.12.7 to 2.13.1

Base: origin/main `66924a127`, branch `claude/upstream242`. Everything below comes from reading and diffing source, except where a command is named. No build, `cargo check`, test or pnpm command was run.

## Summary

- One PR: four manifest and lock files, one User-Agent literal, two version comments, a one-line file name rule for desktop exports, tests. No workflow, capability, `fs_guard.rs` or Kotlin change is expected.
- The normal lock re-resolve after the manifest edit is enough. No unrelated crate moves in the trial lock, so blanket `--precise` updates are not needed.
- Correction to sizing: the `wry` floor bump to `0.58.2` is mandatory, not optional.
- TP3: a missing file inside the scope still answers the OS error. "forbidden path" is new only for a missing path behind a link that leaves the scope.
- TP4: strings such as `notes:2024.txt` change from URL to path. `open` still refuses them, and `read_dir` gains no new reach.
- TP2: the IPC reply rules are the same. TP5, 6, 8, 9: nothing the fork's normal use would notice, with small edge cases listed under Risks.
- Both maintainer answers are in: desktop exports replace forbidden file name characters (MC-16351), and Linux deb/rpm media playback outside the asset scope is accepted (MC-16352). No product question is open; the plan is ready for Gate 1.
- The Windows force-close was not reproduced on the old build, so the PR may say "contains Tauri's fix", not "fixes a reproduced crash".

## Requirements and scope

In scope:
1. The fork builds and runs on Tauri 2.13.1 with the matching plugins, npm packages and CLI. The maintainer has decided this; tilde ranges stay (MC-3294).
2. npm and crate versions agree on major.minor for every pair (`tauriVersionParity.test.ts`).
3. Text and constants that name the old versions are correct again.
4. Guards for the two changed fs-plugin rules the fork depends on (TP3, TP4).
5. When a desktop export saves to Downloads, `\ / : * ? " < > |` and control characters in the file name become `_`, on Windows, macOS and Linux (MC-16351). The Android and web routes keep the name as it is.

Out of scope: new 2.13 features, exact pins, the `-s ours` merge and `Agents/Upstream-Merges.md` (its own later PR), `appSubVer`, `d7eba8929`, updater/os/process/opener/deep-link/global-shortcut/single-instance moves, any clean-up.

## Approach and stages

One PR, in this order.

**S1. Reproducer first.** Change the User-Agent test (R1) to read the expected version from `src-tauri/Cargo.lock`. Run it on the base and record the failure.

**S2. Manifests.** Edit `Cargo.toml` and `package.json` as listed under Expected files.

**S3. Locks.**
- *Cargo:* start from the tracked lock and let cargo re-resolve only what the manifest forces: `cargo metadata --format-version 1 --manifest-path src-tauri/Cargo.toml`, output discarded. Never run a bare `cargo update`.
- *Accept Cargo.lock when:*
  1. `python -I C:/Users/yoonc/AppData/Local/Temp/risu-b715/up242/lockdiff.py <new lock> <up242>/resolve/Cargo.lock` shows no difference.
  2. `cargo metadata --locked` succeeds.
  3. Exactly one `wry` entry exists.
- *If it differs* because a newer patch was published since the trial, pin that crate back with `cargo update -p <crate> --precise <trial version>`. Any other difference stops the stage and is reported.
- *pnpm:* run `pnpm install --lockfile-only`. In the diff of `pnpm-lock.yaml`, only `@tauri-apps/*` entries may move.
- *node_modules:* check first whether this worktree's `node_modules` is a shared junction. If so, do not install through it, because that would change other worktrees. The new types are then checked by CI's `pnpm check`.
- Keep each file's existing line endings (CRLF in the working tree, LF in the index).

**S4. Literal and comments.** Update the User-Agent constant. Update the two "holds for Tauri 2.12.1" comments to 2.13.1; the TP2 diff below is the re-check those comments ask for.

**S5. Boundary guards** G1 to G3 in `fs_boundary_tests.rs`.

**S6. Export names (MC-16351).** Write R2 first and record its failure on the base code. Then, in the desktop branch of `downloadFile`, pass `writeUserFile` the name with `/[\\/:*?"<>|\u0000-\u001f]/g` replaced by `_`. The Android picker branch and the web branch are not touched. The design is under "Export names" below.

**S7. Evidence.** Run targeted tests, mutants, one local Windows run of the Rust boundary tests in a heavy-job slot, then CI, the two manual workflow runs and the device and Windows rows.

### Settled questions

**Lock movement.** `lockdiff.py` between the tracked and trial locks shows 108 differing package names.
- Moves are the Tauri family and what it pulls: tao, wry, muda, tray-icon, rfd, the GTK/glib/webkit2gtk set, system-deps, cargo_metadata, json-patch and similar.
- `objc2-uniform-type-identifiers` is new. The rest are dropped duplicates or crates nobody needs any more.
- reqwest, tokio, `windows-*`, ring, zeroize, jni and miniz_oxide do not move.
- The highest `rust-version` is 1.97. The local compiler is 1.98.1 and every workflow uses stable.

**TP2, IPC reply path.**
- `ipc/channel.rs`, `ipc/format_callback.rs`, `ipc-protocol.js`, `ipc.js`, `core.js` and `process-ipc-message-fn.js` are identical in 2.12.1 and 2.13.1.
- `ipc/protocol.rs` differs only in request parsing (an empty path no longer panics).
- The thresholds stay at 8192 bytes for JSON and 1024 bytes for raw. Android still sends every invoke through postMessage.
- tauri-runtime-wry now runs `evaluate_script` through a main-thread closure instead of a message enum; the call it ends in is the same.
- The rule in `lib.rs` and `tauriByteTransport.ts` therefore still holds.

**TP3, fs scope.**
- `tauri/src/scope/fs.rs` is the same apart from a comment typo. fs 2.8.0 `resolve_path` now checks the allow list against the resolved real path. For a missing path that is the canonical nearest existing ancestor plus the rest.
- *Windows prefixes:* the scope already stores a canonicalised copy (`\\?\C:\...`) of each allow pattern, made by the same canonicalisation. A missing file inside the scope still matches and answers `(os error 2)` or `(os error 3)`. By the same reasoning this covers a linked app-data root, a redirected profile and Android's `/data/user/0`.
- *Desktop deny patterns* (`.folder-roots*`, `.sync-folder*`, `sync-base-*`, `sync-cache*`, `sync-stage*`, `.desktop-shell*`) are now tested on both the given and the real path. That is stricter than before, and no normal store key newly matches.
- *New refusal:* a missing path behind a link or junction that leaves the scope, or in a symlink loop. Existing files there were already refused, so such a setup did not work before either.
- *Storage impact:* only `readDir`, `readFile`, `writeFile` and `rename` go through the plugin. Exists, mkdir, remove and ranged reads use the fork's own commands.

**TP4, `SafeFilePath::from_str`.**
- *Changed strings:* those that parse as a URL with a scheme longer than one letter and nothing starting with `/` after the colon: `content:x`, `notes:2024.txt`, `data:text/plain;base64,AAAA`, `mailto:a@b`. `content://...`, `content:/x`, `file:...` and `http://...` stay URLs.
- *`open` on Android:* needs a URL, so it refuses these before and after.
- *`read_dir` on Android:* the gate now passes them on. The plugin sees a relative path, refuses `..`, and requires a match in the scope of absolute store directories. `./content:x` already took that route in both versions, so nothing new is reachable.
- *Existing rows:* they neither cover nor contradict this. The `read_dir` rows all contain `//`, and the `data:` row of `uris.txt` is used only with `open`, `check_target` and the content rule. G2 and G3 close the gap.

**TP5, HTTP.**
- JS and Rust must move together: the old script with the new crate fails with a missing `client-config` header.
- Requests are now cancelled on page load and window destroy, when the page is gone anyway. No code matches the new "Request cancelled" text.
- One difference remains between the two routes; see Risks.

**TP6, shell.** The page's `kill` now waits for the child to exit. `killOnce` does not wait for it, so nothing visible changes. Grandchildren still survive, as before.

**TP7, Back.** `WryActivity.kt` is unchanged. MainActivity's callback is added last and still decides first. Same result expected; device row N2.

**TP8, relaunch.** The last window going away still ends the process. The fork calls no `prevent_exit` and ignores `ActivityRequested`. No change expected; device row N2.

**TP9, wry Kotlin.** Only `Rust.kt` and `RustWebViewClient.kt` changed. The client still has the 6 overrides RendererLossClient forwards. The new host guard is active only with `androidTauriProtocolHostname`, which the fork does not set.

**Export names (MC-16351).**
- *Place:* `downloadFile` is the only code that writes to Downloads on desktop, so one replacement there covers every such export. Backups and other exports that use the save dialog do not go through it.
- *`fileSafe` is not shared.* It also trims and falls back to the word "reply", which is wrong for a full file name with an extension. Several other exports have their own variants, some of which remove characters instead. Sharing means changing those too, which is clean-up outside this ticket. `fileSafe` stays, and a name it has cleaned passes through unchanged.
- *Empty name:* not caused by this change, because each character is replaced by one `_` and none is removed. Existing behaviour.
- *Trailing dots or spaces on Windows:* not caused, because `_` is neither. Existing behaviour; the preset exports always end in an extension.
- *Windows device names (`CON`, `NUL`, `COM1`):* not caused, because no device name contains `_`. The change makes `CON:x` safe as a side effect. A name that already is a device name stays existing behaviour.
- *Two names becoming one:* this is caused by the change and is left as it is. `a:b` and `a?b` both save as `a_b...`, and a later export replaces the earlier file, as exporting two presets of the same name does today. It follows from replacing with a fixed character, the presets themselves are untouched, and numbering files would change every re-export.
- *Subfolder names such as `a/b`:* the scope allows only files directly in Downloads (`$DOWNLOAD/*`, where `*` does not match a separator), so these fail today. No caller that builds a subfolder name was found, and `src/ts/plugins` does not hand `downloadFile` to plugins as an API.

**Dependabot alert 213, glib (MC-11003).** It was dismissed as tolerable risk with "revisit when Tauri leaves gtk-rs 0.18". This PR meets that condition.
- The alert covers glib `>= 0.15.0, < 0.20.0`. The tracked lock has 0.18.5; the trial lock has one glib, 0.22.11.
- *Disposition:* the vulnerable version leaves the tree, so the accepted risk ends. Nothing has to be reopened or dismissed again. Record it in the PR and the stage handoff, citing MC-11003, and after the merge confirm that the lock on `main` has no glib below 0.20.

**Other checks.**
- The `Plugin` trait has no new method, so `Guarded` forwards everything it did before.
- Permission files for fs, http, shell and dialog differ only in the fs schema and two write sets the fork does not name, so the capabilities stay valid.
- The bundler embeds its Linux GStreamer plugin instead of downloading it. I found no new runner package named for it; bundle-smoke is the proof. Only deb, rpm and `tauri dev` get the plugin. The AppImage would need `bundleMediaFramework`, which the fork does not set.

## Expected files

| File | Change |
|---|---|
| `src-tauri/Cargo.toml` | `tauri` `~2.13.1` in `[dependencies]` and `[dev-dependencies]`; `tauri-build` `2.8.1`; `wry` `0.58.2`; fs `~2.8.0`; dialog `~2.9.0`; shell `~2.6.0`; http `~2.10.0`. Other plugins unchanged. |
| `src-tauri/Cargo.lock` | Produced by S3. |
| `package.json` | api `2.13.0` (there is no 2.13.1 api), cli `2.13.1`, dialog `2.9.0`, fs `2.8.0`, http `2.10.0`, shell `2.6.0`. |
| `pnpm-lock.yaml` | Produced by S3. |
| `src/ts/globalApi.svelte.ts` | `pluginDefaultUserAgent` to `tauri-plugin-http/2.10.0`, and the version in its comment. |
| `src/ts/globalApi.frozenReply.svelte.test.ts` | R1: expected value read from `Cargo.lock`. |
| `src-tauri/src/lib.rs` | `read_range_text` comment: 2.12.1 to 2.13.1. |
| `src/ts/storage/tauriByteTransport.ts` | Comment: 2.12.1 to 2.13.1. |
| `src-tauri/src/fs_boundary_tests.rs` | G1 to G3; the "fs 2.6.0 script" comment to 2.8.0. |
| `src/ts/downloadFile.ts` | Replace the forbidden characters in the desktop branch, with a comment stating the consequence (a colon hides the data on Windows). |
| `src/ts/downloadFile.test.ts` | R2 and G7. |
| `Agents/mc/upstream242.md`, `Agents/stages/2919/STAGE_HANDOFF.md` | The session's records. |

- **`wry` is mandatory:** tauri-runtime-wry 2.14.0 requires wry `0.58.2`. The current `0.57.1` range cannot reach it, so a second wry would enter the lock, and `.github/scripts/android-prepare.mjs` fails unless exactly one resolves.
- **`tauri-build`** keeps its present caret style. It has no npm partner, and the locked version is the same either way.
- **`src-tauri/gen/schemas/capabilities.json`** is tracked and empty. Do not commit a rewritten copy.

## Invariants and compatibility

- I1. Every npm/crate Tauri pair shares major.minor, through a tilde range (MC-3294).
- I2. No crate or npm package outside the reviewed list moves.
- I3. The Android fs gate and scope reach nothing they did not reach before. Changed contract for Gate 2: fs-plugin path parsing and scope checks as security enforcement, so `opus-reviewer` applies.
- I4. A missing file inside the scope answers an OS "not found" error, never a refusal. Failure scenario: storage takes a refusal for a real error, and a fresh profile cannot start.
- I5. No stored format, `.bin`, `.rtb` or key layout changes. An update install reads existing data in place (MC-350).
- I6. Both HTTP routes send the same default User-Agent.
- I7. The updater still requires a signed version (MC-3293). The updater crate does not move; the CLI that signs does.
- I8. A desktop export never hands the fs plugin a name with a forbidden character. Android and web names are unchanged (MC-16351).

## Acceptance scenarios

- A1. Locked builds resolve, and only reviewed packages moved.
- A2. Version pairs agree, and the bundles build with the real CLI.
- A3. A request with no User-Agent carries the plugin's real version on both routes.
- A4. On a fresh profile, reading a missing file or directory is treated as "not there".
- A5. A string with a colon and no slash opens nothing and lists nothing on Android.
- A6. The app starts, loads data, goes Back, exits, restarts, plays media and imports on the Note 9.
- A7. The app starts, loads, exports and sends requests on Windows, and stays up while an IME and UI Automation are used.
- A8. On desktop, an export whose name holds any of `\ / : * ? " < > |` or a control character is saved to Downloads as a visible, complete file with `_` in their place. On Android and the web the suggested name is unchanged.

## Required tests

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| R1 | A3. frozenReply test: the default `User-Agent` equals `tauri-plugin-http/` plus the version locked in `Cargo.lock` | Regression reproducer, DESIGNED, NOT DEMONSTRATED | `66924a127`: expects `2.8.1` (locked), receives `2.8.0`. The constant was already stale. | The tracked `Cargo.lock` |
| R2 | A8. For each of `windows`, `macos` and `linux`: `downloadFile` hands the fs plugin the exact expected name, with all the bytes. Cases: `GPT:creative_preset.risup` to `GPT_creative_preset.risup`; `My preset: x_preset.risup` to `My preset_ x_preset.risup`; one name holding all nine characters plus U+0000 and U+001F | Regression reproducer, DESIGNED, NOT DEMONSTRATED | `66924a127`: the recorded `writeFile` name still holds the original characters, in every case. | Names built as `downloadPreset` builds them; the existing plugin-fs recorder in `downloadFile.test.ts`. The recorder proves the name handed over, not the file on disk; W6 proves that. |
| G1 | A4. Through the plugin on a desktop target: `read_dir` of a missing directory and `read_file` of a missing file inside the scope answer text matching `(os error 2)` or `(os error 3)`, not "forbidden path". On unix, repeat with the data root behind a symlink. | Compatibility guard, passes before and after | None | `harness("windows", ...)` over a temp root, `harness_in` for the link |
| G2 | A5. On an Android target, `open` refuses `content:x`, `notes:2024.txt`, `ab:c`, `data:text/plain;base64,AAAA` and `mailto:a@b` at the gate | Compatibility guard, passes before and after | None | Strings as the page sends them |
| G3 | A5. On an Android target, `read_dir` of the same strings and of `content:../x` returns an error and never a listing | Compatibility guard, passes before and after. The refuser changes from gate to plugin, so assert the outcome, not the text. | None | Same strings, with a planted store directory |
| G4 | A2. Existing `tauriVersionParity.test.ts` | Compatibility guard | None | Tracked manifests |
| G5 | I3. Existing `fs_boundary_tests` t1 to t9 and the folder and desktop-shell scope tests, unchanged | Compatibility guard | None | Existing |
| G6 | A6. Existing `RendererLossTest` (6 overrides, all forwarded) against the new wry Kotlin | Compatibility guard | None | Generated Kotlin from the locked wry |
| G7 | A8. `My preset: x_preset.risup` reaches the Android picker's `defaultPath` and the web anchor's `download` unchanged | Compatibility guard, passes before and after | None | Same test file; the existing T1 and T5 use names without such characters, so they cannot show this |
| D1 | A7. Windows rows W2 and W3 | Diagnostic: the crash was not reproduced on the old build | None | Test-build installer |

- If an existing boundary test must change to pass, stop: that is a changed contract, not a test update.
- G1 to G3 also run once on Windows locally, in a slot (`cargo test --locked --lib fs_boundary`). No CI job runs Rust tests on Windows, and the canonical-prefix answer to TP3 is Windows-specific.

## Mutants to kill

| Mutant | Must fail |
|---|---|
| M1. User-Agent literal set back to `2.8.0` | R1 |
| M2. `tauri-plugin-fs` range changed to a caret | G4, first test |
| M3. `@tauri-apps/plugin-http` left at `2.8.0` | G4, both pair tests |
| M4. `android_verdict` lets `open` accept a `SafeFilePath::Path` | G2 |
| M5. One forwarded override removed from `RendererLossClient` | G6, `theClientDeclaresEveryOverrideOfWrysClient` |
| M6. The replacement removed from the desktop branch | R2 |
| M7. One character class dropped from the pattern, for example the control characters | R2, the all-characters case |
| M8. The replacement moved above the platform branches, so Android and web names change too | G7 |

Two sensitivity checks change the test setup, not a product rule:
- Granting a sibling directory instead of the temp root must turn G1 into "forbidden path".
- Calling `read_dir` on the planted directory's real path must produce a listing, which shows G3's harness can list.

## Evidence by workflow

| Workflow | What it proves here | What it does not |
|---|---|---|
| `rust-check` (automatic) | `cargo check --all-targets --locked` and `cargo test --lib --locked` on Linux: G1 to G3, G5, capability names | Windows, macOS, Android compile |
| `bundle-smoke` (automatic) | deb and AppImage build with the real CLI, so npm/crate versions match and the new GTK set links | The Linux app is not started |
| `ci.yml` (automatic) | R1, R2, G4, G7, `pnpm check` with the new types, web build, server smoke; `android-jvm` compiles the new Kotlin and runs G6 | Native Rust for Android |
| `android-build.yml` (manual, `debug`) | The only CI build of the Rust code for Android; its APK serves the Note 9 rows | An update install: its debug key differs from other builds. The release manifest: Tauri's debug manifest adds `ACCESS_LOCAL_NETWORK`, release builds do not get it |
| `desktop-test-build.yml` (manual) | The only CI compile for Windows and macOS; its installer serves the Windows rows | Running on macOS |

Start both manual runs on the PR's final application code. A later change to `src-tauri/**` or the manifests makes them stale.

## Device and Windows rows

Synthetic data only. Any crash, error dialog or missed limit is a fail. Record the build's commit with each row.

**Note 9, debug APK**

| Row | Steps | Pass |
|---|---|---|
| N1 | Import a synthetic `.bin` through the system picker, force-stop, start again | The chat list with the imported character shows within 60 s, and an image asset renders |
| N2 | With an overlay open, press Back; press Back at the root; press it again; start the app from the launcher | Overlay closes; the quit prompt shows; the app exits; the new start reaches the chat list within 60 s |
| N3 | Play one audio or video asset | Playback starts within 10 s and seeking works |
| N4 | Against a local `http:` mock: (a) run a connection's test button, which uses the HTTP plugin; (b) send one non-streamed chat, which uses the fork's native route, and let it finish while the app is in the background | (a) reports success; (b) the reply is in the chat within 10 s of returning; the mock logged `tauri-plugin-http/2.10.0` for both |

**Windows, test-build installer**

| Row | Steps | Pass |
|---|---|---|
| W1 | Start on a fresh profile, import a synthetic `.bin`, quit, start again, then launch a second copy; use the tray icon | No storage error on the fresh profile; data is there after the restart; the second launch focuses the first window; the tray menu works and its icon is gone after quit |
| W2 (diagnostic) | With the Korean IME on, click between two text fields 50 times while a reply streams | The process is still running, with no Application Error event for it |
| W3 (diagnostic) | Run Narrator or Accessibility Insights over the window for 5 minutes while a reply streams | Same as W2 |
| W4 | Export a chat to Downloads, and a backup through the save dialog | Both files exist and are not empty; the backup imports again |
| W5 | Send one non-streamed chat to a local mock; start and stop one stdio MCP server | The reply arrives and the mock logged `tauri-plugin-http/2.10.0`, which shows the plugin sent it; the server process is gone within 10 s of stopping |
| W6 | Export presets named `GPT:creative`, `My preset: x` and `a/b?c` | Downloads shows `GPT_creative_preset`, `My preset_ x_preset` and `a_b_c_preset` files, none is 0 bytes, and each imports again |

W2 and W3 passing shows the new build survived that run. It does not show that the old build would have crashed.

## Product decisions

Both are maintainer rulings of 2026-12-25, recorded in `Agents/mc/upstream242.md`.

| Entry | Ruling | Kind |
|---|---|---|
| MC-16351 | Desktop exports to Downloads replace forbidden characters with `_`, on Windows, macOS and Linux | product ruling |
| MC-16352 | Linux deb and rpm media playback outside the asset scope is accepted, named in the PR and the next release notes; no follow-up issue | product ruling |

Evidence behind MC-16351: on this PC, opening `GPT:creative_preset.risup` for writing with Python left only `GPT`, 0 bytes, in the folder. That the fs plugin takes the same route is read from its source, not run; W6 checks the fixed result.

## Risks and trade-offs

- **Crash fix not demonstrated.** The Windows fix is confirmed in tao's source (the assertion became a warning), not by a reproduction.
- **Linux is built, not run.** The GTK and WebKit crates move to new incompatible versions, while the system libraries stay GTK 3 and WebKitGTK 4.1. No CI job or listed row starts the Linux app. State this in the PR.
- **Linux deb and rpm media scope, accepted (MC-16352).** Audio and video elements there now play `asset://` files through a GStreamer plugin that ignores the asset scope. A card can name any local file the user can read, and the app plays it. No way for a card to read or send the contents was found, but the plugin's own source was not read. The AppImage is not affected. Name it in the PR, and put the sentence for the next release notes in the stage handoff.
- **Changed export names.** The saved name can differ from the preset's name, and on Linux and macOS this also changes names those systems allow, such as `My preset: x`. Two names that differ only in forbidden characters now share one file. Both follow from MC-16351; name the first in the PR.
- **HTTP header bytes.** The plugin now sends header characters U+0080 to U+00FF as one byte each. The frozen-page Android route still sends UTF-8. A non-ASCII header value can therefore differ between the routes. Known limitation; no fork caller was found that depends on it.
- **Outward links.** A missing path behind a link that leaves the scope is now refused. Such setups already failed on existing files.
- **Lock size.** 108 names are too many to review by eye. The trial-lock comparison and `--locked` are the control.
- **Rollback.** Revert the PR. No stored data changes.

## Premises

| Premise | Status |
|---|---|
| Move now, tilde ranges kept | INHERITED FROM SIZING (maintainer decision) |
| Target versions, published and older than the release-age limit | REOPENED (npm packages and trial lock) |
| tauri-runtime-wry 2.14.0 requires wry 0.58.2 | REOPENED (its `Cargo.toml`) |
| No unrelated crate moves | REOPENED (`lockdiff.py`) |
| IPC reply rules unchanged | REOPENED (diff 2.12.1 to 2.13.1) |
| Missing file in scope answers the OS error | REOPENED by reading; execution owed by G1, including the Windows run |
| `SafeFilePath` change and Android reach | REOPENED (source diff, gate, scope); execution owed by G2 and G3 |
| Plugin User-Agent comes from its crate version | REOPENED (`commands.rs`) |
| Forbidden characters are replaced on all three desktops | Maintainer decision (MC-16351) |
| `downloadFile` is the only desktop writer to Downloads | REOPENED (search for `BaseDirectory.Download` and `writeUserFile` in `src`) |
| glib leaves the range of alert 213 | REOPENED (alert data and trial lock) |
| `Plugin` trait and permission names unchanged for the fork | REOPENED (diff) |
| wry's Android client still has 6 overrides | REOPENED (diff); proven by G6 |
| tao no longer aborts on overlapping repaint | REOPENED (diff); not reproduced |
| GStreamer reads bypass the asset scope | REOPENED in part (tauri `app.rs`; config documentation cited in GRILL.md); the plugin's own source was not read. Accepted by MC-16352 |
| Triage of `95be68429` and `d7eba8929` | INHERITED FROM SIZING |

## Open items

1. Not opened: the Rust side of `run_mobile_plugin` that picks the Android activity launcher. The page path passes no origin, so SafTreePlugin should behave as before; the picker step of N1 covers import, not folder picking.
2. If the local Windows run of G1 to G3 cannot get a slot, W1 is the only Windows evidence for TP3. Say so in the PR.

### Artifacts

All under `C:/Users/yoonc/AppData/Local/Temp/risu-b715/up242/`: this file; `lockdiff.py`; `edit2.py`; `crates/dl/`; the unpacked `crates/tauri-2.12.1`, `crates/tauri-runtime-wry-2.12.1`, `crates/tauri-plugin-http-2.8.0` and `crates/tauri-utils-2.11.1`; `npm/`. The colon check's temporary folder has been removed. No repository file was changed.
