# #1682 stages 2 and 3: device rows (module presets, persona module sets), 2026-12-15

Observations and verdicts for the device rows #2084 (stage 2) and #2089 (stage 3) owed. Docs only; no application code changed. Authority: MC-12060..12069 (`Agents/mc/modpreset.md`), MC-12080..12087 (`Agents/mc/modpersona.md`), `Agents/stages/1682/STAGE_HANDOFF_S2.md` and `_S3.md`. The PR says `Refs #1682`; the issue stays open (stage 4 remains).

## What was run, on what

| Item | Detail |
|---|---|
| Code | origin/main `568be8acc66339f4106de6e056ec5ac0a63349cf` (merge of #2091; contains #2084 and #2089), detached scratch checkout, `git status` after the build showed only `AndroidManifest.xml` and `gradlew` as modified, `git diff --ignore-cr-at-eol --stat` printed no files (the orchestrator's own run, saved as `post-build-diff.txt` in scratch; line endings only). |
| APK | `build-apk.ps1 -Kind release` (no measure flag), unsigned sha256 `64D7D3917C96D3D8839F24791B668B2CBC9132843BD7F4A9501B7DE187AB7CDA`; re-signed with the persistent test key (zipalign, apksigner verify exit 0), signed sha256 `C8FD012D22BD1D2B660AEC8E635112E1E4D3A0CF22DCBF19A9C80F8BEBE51856`. Installed by the reset helper `start`, no signer mismatch. |
| Phone | Phone 1 (a playground Note 9, serial `29f3cde9193f7ece`), `note9` lease `dm-phone-1`, ports 6280 and 6281, one device-tester run per step (R1, R2, R3). Wi-Fi off, no reverses. Helper `end` ran `pm clear`, census equal to baseline; the helper's own output read `released` and `baseline: equal`, and `lease-status` afterwards showed no holder and no reset owed. Fresh profile, synthetic modules and personas only. |
| Desktop exe | `vite build` then `cargo build --release --features custom-protocol` in a scratch checkout of the same SHA, sha256 `33F4C420348EE4BEB5685C85DE63D0230295AD0F60C176D050600D6DC1A495BE`, production build (not the dev server). Run on the declared synthetic-only sandbox profile, CDP port 9751, no OS-level input. |
| Machine | The maintainer's Windows 11 PC for the desktop row. Numbers carry no performance claim. |

Raw run records (scratch, not in the repository): `%TEMP%\risu-b715\devmod\r1\result.md`, `r2\result.md`, `r3\result.md`, `pc\result.md`.

## Verdicts

| Row | Verdict | One line |
|---|---|---|
| S2-1 save, apply, Undo, stale Undo | PASS | Apply set the preset's modules with an Undo note; Undo restored the prior set; after a hand toggle Undo refused with "The enabled modules changed since, so nothing was restored." |
| S2-2 phone default, force-stop then launch | PASS | Hand-changed set was replaced by the default's set after force-stop and start. |
| S2-3 Back-quit then Recents | PASS | New process, default applied (a launch, as MC-12069 item 1 says). |
| S2-4 background kill then Recents | PASS, behaviour only | New process, hand change survived, default not applied. The saved-instance signal itself was not observed (see below). |
| S2-5 delete the default preset | PASS, with a limit | Delete confirm said the phone default will be cleared; the relaunch applied nothing, no crash. "Default cleared" is inferred (see below). |
| S2-6 default naming a preset that does not exist | NOT RUN | The app offers no way to create a dangling default (delete clears it, MC-12061); not hand-edited. S2-5 is the app-reachable form. |
| S2-7 reboot launch | NOT RUN | Not exercised. |
| W1 desktop restart marker | PASS for (a), (b), (c); (d) NOT RUN | After the app's restart the hand change survived and `launch_was_restart` was true; a fresh start applied the PC default; the marker was written by Rust and consumed within 31 ms. (d), a stale marker, cannot be produced by the app. |
| P3-1 persona Modules section at phone width | PASS | Section collapsible, three rows 44 px tall inside 411 px, no horizontal overflow, set persisted across a reopen within the same session (no force-stop). |
| P3-2 persona switch in an open unbound chat, unload on | PARTIAL | Switch perA to perB and back ran with the chat open, no crash, the global set unchanged; the stub load and "not unloaded" are not visible in any UI surface, so the stage 3 contract is not shown on device. |
| P3-3 TalkBack on the Modules section | PASS | Every control reachable by swipe in order; labels and states spoken; a checkbox toggles with state announced; teardown read back clean. |

## What each row showed

### S2-1 to S2-5 (OBSERVED, phone 1)

- Modules modA, modB, modC were created through Settings > Modules > Create Module. Preset `devA` = {modA, modB}. After a hand change to {modB, modC}, Apply gave {modA, modB} and a toast with Undo; Undo gave {modB, modC} with "Restored the previous modules". The second pass (apply, hand toggle of modC, Undo) left the set unchanged with the stale message. A first Undo attempt missed the toast because the screenshot delay let it expire; the repeat chained apply, read and tap quickly.
- S2-2: force-stop then `am start` (set "off modA, off modB, ON modC" before, "ON modA, ON modB, off modC" after). Launches used `am start -n .../.MainActivity`, not a launcher-icon tap (the guard allows that form only).
- S2-3: two Backs within 0.4 s ended the process (single Backs left it resumed); Recents card tap gave a new pid, set equal to devA. Applied as expected.
- S2-4: HOME, then `am kill`, `pidof` empty; Recents tap gave a new pid on the Home page (the open Modules overlay was not restored), set unchanged, devA not applied. The run saw no saved-instance log line, so the evidence for "not a launch" is behavioural. It matches MC-12068 and MC-12069 item 1; it does not prove the Kotlin saved-instance path was the cause.
- S2-5: confirm text `Delete preset "devA"? It is the phone default, so that default will be cleared.`; after YES the panel read "No presets saved." and there is no Phone default selector, so "cleared" is inferred from absence. Relaunch applied nothing; no toast in the early shot. Logcat from S2-3 to S2-5 (pids 14700, 15348, 15732, 16075): no FATAL or Exception from the app; S2-1 and S2-2 logcat was not captured.

### W1 (OBSERVED, desktop exe)

- Three synthetic `.risum` files imported through the app's import button (file chooser intercepted over CDP), two enabled (Synthetic Module 0 to 2 were already enabled, so the set at save was five), preset `pcA` saved and set as the PC default. A hand change was made (Beta off, Gamma on).
- Before the restart `launch_was_restart` was false and the marker absent. The restart was triggered by invoking `plugin:process|restart` (what `relaunch()` calls) over CDP, not by a UI action: the app's own callers are the backup restore and the updater, both destructive or network. A poller saw the marker `v1 <unix ms>` appear and vanish 31 ms later; the new process (same port) read `launch_was_restart` true and the hand change survived.
- After killing that process tree and starting fresh, `launch_was_restart` was false and the set equalled `pcA`'s.
- Left behind in the sandbox profile: preset `pcA` as PC default and modules PCMOD-Alpha, PCMOD-Beta, PCMOD-Gamma (not cleaned through the UI; timebox). The next desktop start on that profile applies `pcA`.

### P3-1, P3-2, P3-3 (OBSERVED, phone 1)

- The persona Modules section exists only in the "New Settings screen (preview)" (SettingsShell); the classic Settings > Persona page has none. The preview was turned on through the app's own setting and stays ON on the phone (the helper's `pm clear` removed it afterwards).
- P3-1: header `Modules 0 on`, `aria-expanded` false then true; the hint wraps inside the width; each row 44 px tall, 374 px wide in 411 px; no horizontal overflow. The search field and missing-count line did not show (3 modules; the search shows from 8; no missing refs), so those two were not exercised. The shell persona editor has no Cancel or Save: edits apply live, the controls are Choose picture, Use, Export, Duplicate, Delete and the back arrow.
- P3-2: the unload option is "Archive characters and modules at startup", already ON. The chat was a new character's Chat 1, treated as unbound from the persona page line "used in chats with no persona set" (inferred). No message was sent. The global set was read once, after switching to perB and back to perA, and read "off modA, ON modB, ON modC", the same as before; the chat stayed open. The in-chat Modules dialog showed modA ticked before and after the switch, and could not be told apart from the persona set. Nothing reads loaded versus stub.
- P3-3: with TalkBack on through tbdriver gestures only, the focus order in perA's editor ran Settings menu, Personas heading, Search settings, Choose picture, Name, Note, Description, Large portrait, In use (disabled), Export, Duplicate, Delete, linked-chats notes, Modules header, hint, then each module's checkbox followed by a separate text node with the same name (two stops per module), then the system handle. The header reads "Modules 1 on" with collapsed or expanded state. A toggle announced the state and the header count followed. The Modules section is the last block, so no editor controls come after it, and the back arrow is first in the order and returned to the list. TalkBack words are Korean (device language), labels English. Teardown read back null, 0, null.

## Not run, limits and follow-ups for the maintainer

- Not run: a message send in P3-2, a launcher-icon tap (launches used `am start`), reboot (S2-7), a dangling default (S2-6), a stale marker (W1 d), a persona-set missing count and search field on the phone, persistence after force-stop, the in-effect load state in P3-2.
- Proposed ticket for lane A (not a defect): P3-2 needs a way to observe the loaded or stub state of a persona-set module (a test-only readout or an existing debug surface); unit tests carry the contract until then.
- Observation for lane A: the two stops per module under TalkBack (checkbox, then a text node with the same name) are not claimed as a defect; a ticket is the maintainer's call.

