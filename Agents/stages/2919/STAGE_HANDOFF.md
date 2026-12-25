# #2919 stage handoff: port PR (2026-12-25)

Two stages. Stage 1 is PR #2929 (branch `claude/upstream242`), application code in commit `23c1a34ee`, merged as `a80cf9e82`. Stage 2 is the `-s ours` merge PR (branch `claude/upstream242-merge`), see the end. Tier 2. Decisions: MC-16350 to MC-16352 (`Agents/mc/upstream242.md`). Triage: `SIZING.md`. Design: `PLAN.md`. Gates: `GATE1.md`, `GATE2.md`.

## What it does
- Tauri 2.12.7 to 2.13.1, with the CLI and the fs, dialog, http and shell plugins. Tilde ranges stay (MC-3294); upstream's exact pins are not taken.
- Exports to Downloads on a desktop replace `\ / : * ? " < > |` and control characters with `_` (MC-16351).
- The native Android HTTP route names plugin version 2.10.0. Its test reads the version from `Cargo.lock`.
- New fs boundary tests: strings with a colon and no slash, and the "not found" answer the storage layer reads.
- One frozen-page diagnostic test sends no body any more: the new plugin reads an upload through a `Response`, which that test's page model stalls. Gate 2 got the same hang from the old plugin under an equal model.

## Results
- Gate 1 [EDITORIAL]. Gate 2 [EDITORIAL], no product code finding; its two wording items are applied.
- CI on `23c1a34ee`: CI, Rust check, Bundle smoke, Docker check, Label by path, `android-build.yml` (debug, aarch64) and `desktop-test-build.yml` (all targets) are green.
- Windows Rust, local: the 60 `fs_boundary` tests pass. Mutant M4 is killed, and both sensitivity checks fail as planned. Full `cargo test --lib`: 2129 passed, 1 failed, 6 ignored. The failure is not from this PR, see Leftovers.

Note 9 `29f3cde9193f7ece`, CI debug APK (SHA-256 `defb36ec...f4b3`), synthetic data:

| Row | Result |
|---|---|
| N1 import, force-stop, restart | Met. List back within about 16 s, 20 of 20 images loaded |
| N2 Back | Not met for one overlay: Back with the classic composer menu open also leaves the chat. That menu has no Back handler and this PR does not touch it. The sidebar and the connection sheet closed alone. Quit and restart: met, data kept |
| N3 audio, and a video row added for MC-16350 | Met: play, pause, seek; the video resumed after Home |
| N4 HTTP | Met: connection test, and a reply that arrived while the app was in the background. Both logged `tauri-plugin-http/2.10.0` |

Every quit with Back (2 of 2) logged `FORTIFY: pthread_mutex_lock called on a destroyed mutex`, with no crash dialog. Older builds did the same in 3 of 3 quits (#281, `Agents/Findings-2026-11-30-device-run-dq-r1.md`).

Windows, the CI release exe unpacked from its installer (exe SHA-256 `8d32ede1...27e7`), synthetic data. It was not installed, because the installer would have taken over the file associations of the RisuAI on that PC:

| Row | Result |
|---|---|
| W1 first start, import, restart, second copy, keep in tray | Met. The tray menu itself was not run |
| W2 Korean IME | Not run: it needs real keyboard input |
| W3 UI Automation client for 5 minutes with 600 resizes during a stream | Met: process alive, no error event. No focus event occurred, so focus handling was not exercised |
| W4 chat and backup export | Met. The backup imports again; all 72 assets, 20 characters and 46 chats match. The preset list differs only in an added `slot` (1, 2, 3) on each preset; no field is lost and no value changed (lane A decoded both files) |
| W5 HTTP and a stdio MCP server | Met |
| W6 export names | Met: `GPT_creative_preset`, `My preset_ x_preset`, `a_b_c_preset`, each imports again |

## Not shown
- The tao crash was never reproduced, before or after. The PR contains Tauri's fix; it does not demonstrate it.
- Nobody started the Linux or macOS app.
- No installer and no update install was run.

## For the next release
- Row: install the published 0.1.4, add synthetic data, update it to the new build on Windows, and on Android with the release key. That the updater still works rests on reading its source.
- Sentence for the notes (MC-16352): "On Linux .deb and .rpm installs, a character card can make the app play any audio or video file your user account can read. The AppImage is not affected."
- Sentence for the notes (MC-16351): "Files exported to Downloads on a desktop now have characters such as : and ? replaced with _."

## Leftovers
- `sync_folder::tests_vectors::s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` fails on Windows. It fails the same way on the base `64ce31a05` with Tauri 2.12.7: a key such as `assets/a:b.png`, marked for POSIX, is joined on a Windows host, where `a:` is a drive prefix. CI runs Rust tests on Linux only. For the sync folder work (#2585); lane A passed it to that session.
- The classic composer menu has no Back handler (row N2): #2945.
- `TEST_MANIFEST` in `lib.rs` is probably no longer needed, because tauri-build 2.8.1 links a manifest into test binaries (Gate 2, optional).

## Stage 2: the merge PR
- Upstream was fetched again on 2026-12-25: nothing newer than `d7eba8929`.
- `git merge -s ours upstream/main` on `a80cf9e82`; its tree equals main's. After it, `git rev-list --count HEAD..upstream/main` is 0.
- `Agents/Upstream-Merges.md` has the dated section. `appSubVer` and `version.json` carry `up2026.12.242`. In `docs/wiki/Changes-from-upstream.md` the sentence on the latest upstream merge names 2026.12.242; the example for the published 0.1.4 keeps `up2026.12.241`, which that release shows.
- Merge it with a merge commit, never a squash or rebase. It closes #2919. No stage follows.
