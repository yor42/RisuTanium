# #1793 stage handoff

- Branch `claude/1793` off origin/main `688e8407e`; PR number in the PR body once open.
- Decisions: Back from a chat leaves it for Home (DD-040, already decided); Utility screen and its panels close like their own controls (MC-505). See `Agents/mc/1793.md` (MC-10650).
- Changed: `src/ts/chatLeaveBack.ts` (new), `src/App.svelte` (one script-level call), `src/lib/Utility/UtilityScreen.svelte` (four Back effects); tests `src/ts/chatLeaveBack.test.ts`, `src/lib/Utility/UtilityScreen.back.svelte.test.ts`.
- Tests: 5 of 7 new tests fail on base (revert / no-op mutant), all pass after; whole `src/lib/Utility` plus `App.studioWindowBack`, `backHandlers` and the new tests: 43 files, 650 tests pass. `pnpm check`: see PR body.
- Owed: device row DV-back1 (adb KEYCODE_BACK on a leased Note 9, synthetic data): on Utility, Back returns to Home; with the preset editor open, Back closes the editor first; in a chat, Back goes to Home; on Home, Back shows the quit toast. It needs an APK build (`android-build` lease), not run in this session. The issue stays open until that row passes, so the PR says "Refs #1793".
- Not covered: Playground (selectedCharID < 0) Back, mouse-back and Esc for chat-to-Home (DD-040 names them; only Android Back is changed here).
- Next: no next stage.
