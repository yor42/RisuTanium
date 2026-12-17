### MC-12360 — rel012verify: Wi-Fi window for the real in-app update, switched by hand, 2026-12-17

- Tag: maintainer ruling. Date: 2026-12-17. Related: MC-11740, MC-3773, `Agents/Findings-2026-12-17-0.1.2-update-verify.md`.

**Ruling.** The maintainer authorized one Wi-Fi window for the Android #2065 run and, asked with AskUserQuestion because the guard refuses every Wi-Fi enable (DZ-8), chose to switch Wi-Fi on and off by hand. The session read `net-status` before, during and after; the runner never touched Wi-Fi.

### MC-12361 — rel012verify: the window moved from phone 1 to phone 2, 2026-12-17

- Tag: maintainer ruling. Date: 2026-12-17.

**Ruling.** Phone 1 was leased by another session (ticket 2125), so the lease went to phone 2. The maintainer, asked, ruled the same single window on phone 2. Phone 1 was not touched.

### MC-12362 — rel012verify: desktop updater allowed to reach GitHub for one run, 2026-12-17

- Tag: maintainer ruling. Date: 2026-12-17. Related: plan 2.3 Q4.

**Ruling.** The Rust-side updater of the installed 0.1.1 may reach `github.com`, `api.github.com` and the asset-store redirect for one run; the WebView block flags stay on and were read back before each CDP step. No proxy was used (option a).

### MC-12363 — rel012verify: the Fold 7 is the maintainer's; the PR refs and closes nothing, 2026-12-17

- Tag: session decision following the brief. Date: 2026-12-17.

**Decision.** The Fold 7 update is not run by any agent. The PR says "Refs #2065, refs #2064"; the maintainer or lane A closes after reading the page.

### MC-12364 — rel012verify: 0.1.2 passed the pre-publish checks and the maintainer published, 2026-12-17

- Tag: session verdict. Date: 2026-12-17.

**Decision.** Signer, package, versionCode 1002, six-file delta, `latest.json` and `latest-android.json` all matched (`Agents/Findings-2026-12-17-0.1.2-draft-verify.md`); the maintainer published after the AskUserQuestion round.

### MC-12365 — rel012verify: stored-key survival is shown only by the mask, 2026-12-17

- Tag: session decision. Date: 2026-12-17.

**Decision.** The connection edit screen shows no readable key, so the plan's in-page key hash compare was impossible. The check recorded is the same entry with the same mask and last four characters before and after the update; it is not a decryption proof and the page says so.

### MC-12366 — rel012verify: the desktop census has no pre-update UI baseline, 2026-12-17

- Tag: session decision. Date: 2026-12-17.

**Decision.** The pending offer dialog unmounts the desktop UI at boot and the restore needs a native dialog (no OS input allowed), so the desktop data check rests on the profile file census (identical across control boots and the update). Accepted as a recorded limit, not retried.
