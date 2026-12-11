# STAGE_S6_HANDOFF #1265 (T2), 2026-12-12

Delivered: PLAN stage S6, the device rows S2b, S3 and S4 left owed. Records only, no application code. PR from `claude/1265`, `Closes #1265`. Entries: `Agents/mc/1265.md` (MC-10740, MC-10741; 10742..10749 unused).

## Scope ruling
The 2026-12-11 staging asked the policy questions again. The maintainer ruled that the 2026-12-04 policy (MC-7190..7198) and S1 to S5 stand, and that the rest of #1265 is the owed device rows (MC-10740). No en.ts keys, no locale work: every string these rows read shipped with S2b to S4.

## Build and platform
- APK: debug build of origin/main 4c12056ae68ef518d2d3ccbc22174760829c7084, SHA-256 E69E22335EFE0414E087A9353175424A15F4C51F503D1AA46AF3577A89F76AD9, built in a detached worktree under the `android-build` lease. That worktree's diff with `--ignore-cr-at-eol` was empty.
- Phone: Note 9 phone 1 (SM-N960N, `29f3cde9193f7ece`), WebView Chrome 156.0.8078.47, Wi-Fi off (net-status at start, at every launch and at the end), synthetic data, lease `r1265-n9b`. The phone held a release-signed app, so install failed with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`; under MC-3874 the session uninstalled it and installed the pinned debug APK (evidence `signer-mismatch.md` in the run folder). The lease was released clean (end census equal to baseline).
- Model: a scratch OpenAI-compatible mock outside the repository (`%TEMP%\risu-b715\1265\tools\seqmock.mjs`) answering scripted `write_file`/`edit_file` calls, reached through `adb reverse`. Its log keeps step, tool name and offered tools, never arguments.
- Why not on the PC: Utility is shown only on the desktop or Android transport (`utilityVisible` in `src/lib/Utility/utilityGate.ts`: store2 and desktop or Android transport). A PC browser leg on a scratch production Node server (dist of the same commit) found no Utility screen and no approval settings, so it ran none of its rows (`%TEMP%\risu-b715\1265\pc\run\result.md`).
- Run evidence: `%TEMP%\risu-b715\1265\n9\run2\result.md` (411 CSS px, rows 2 to 5) and `result-360.md` (360 CSS px via `wm density 480`, restored to 420 and read back), screenshots and `adb-commands.log` beside them.

## Device rows (observed by a device-tester; screenshots opened by the tester, W-3 also by the session; DV-1265-3 is a PASS inferred from the allowance end rules, see its row)
| Row | PLAN | What was seen |
|---|---|---|
| DV-1265-1 | acceptance 13, TS-17 at 360 px | At 360x668 the workspace-write dialog shows "Allow once", "Allow file writes for this reply", "Always allow this tool in this workspace", "Deny" in that order, all inside the viewport with 8 px gaps and hit-tested. The chip "Allowed for this reply: file writes" (two lines) and its End button fit the header without clipping; End's accessible name is "End the permission given for this reply". The AGENTS.md dialog shows the red instruction banner in full and only "Allow once" and "Deny". The same checks also passed at 411 px. |
| DV-1265-2 | acceptance 4 | After "Allow file writes for this reply", the next write ran with no dialog, labelled "allowed for this reply". An AGENTS.md write in the same run still asked (banner, once and Deny only). The chip was gone after the run ended. End on the chip ended the allowance at once, and the next write asked. |
| DV-1265-3 | acceptance 7, S2b Settings row | Settings > Advanced "Workspace tool approvals" listed the edit_file grant ("File writes"). "Revoke all" showed its confirm text; on YES the list read "No workspace tools are always allowed.". The write waiting in the same run then asked, which a live allowance would have skipped (the run had not ended and End was not tapped); the log has "Approval ended (settings)". The tester could not time the revoke apart from the end of the mock's 60 s delay. The delay alone cannot end an allowance, so the dialog shows the revoke ended it. |
| DV-1265-4 | S4 log row | "Tool approvals" listed every decision (once, this reply, always, denied, "Allowed without asking (this reply)", "Approval ended" with source) with no horizontal clip at 411 px. The workspace filter narrowed to "S6 test" (the settings-sourced entry has no workspace). Clear log: cancel kept the entries, YES emptied the list. |
| DV-1265-5 | S4 notices, S2b "not saved" | Audit file made read-only (app-storage `chmod` on the playground): "Approval log can't be saved" showed once per launch, the dialog still asked each time, and nothing was written. Audit file truncated to 7 bytes: "Clear log" was disabled with "The saved log cannot be read by this version...", and the bytes were unchanged after a later denied call. Grants file truncated: answering Always showed the notice that saved approvals could not be read and that new approvals last until restart. The approval covered a later run in the same launch ("saved approval") and asked again after a cold start. |

## Not run, and why
- Hosted Node build, two pages (S4 row): does not apply. A hosted page has no Utility (the gate above), so it never writes tool audit entries. The cross-page merge stays covered by TS-31.
- "Needs approval again" in Settings (S2b row): no UI route creates a stale grant. TS-4 and TS-22 cover it.
- stdio dialog line, acceptance 22: needs the desktop app (`stdioSpawnRefusal`: desktop transport only). Handed to #1268's owed desktop stdio rows (P1 and P3, same desktop build and synthetic server).
- Hybrid no-workspace hint: Hybrid is not built (#1271 open). It rides #1271's device rows.

## Found on the way (outside the policy layer)
- In the Utility header the Sidebar button covers the Back button: their rects overlap and `elementFromPoint` at Back's center hits Sidebar. Seen at 360 and 411 px.
- The Utility header scrolls with the page, so the "Allowed for this reply" chip (MC-7852) is off-screen whenever a conversation is scrolled down; the testers scrolled to the top to see it.
Both are in `src/lib/Utility/UtilityScreen.svelte`, the screen layout, and are filed as one follow-up issue (see the PR body). No open issue matched.

## Leftovers
None owned by #1265 after this PR: the four rows not run are dispositioned above.
