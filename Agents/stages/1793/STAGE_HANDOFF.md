# #1793 stage handoff

- Branch `claude/1793` off origin/main `688e8407e`; PR number in the PR body once open.
- Decisions: Back from a chat leaves it for Home (DD-040, already decided); Utility screen and its panels close like their own controls (MC-505). See `Agents/mc/1793.md` (MC-10650).
- Changed: `src/ts/chatLeaveBack.ts` (new), `src/App.svelte` (one script-level call), `src/lib/Utility/UtilityScreen.svelte` (four Back effects); tests `src/ts/chatLeaveBack.test.ts`, `src/lib/Utility/UtilityScreen.back.svelte.test.ts`.
- Tests: 5 of 7 new tests fail on base (revert / no-op mutant), all pass after; whole `src/lib/Utility` plus `App.studioWindowBack`, `backHandlers` and the new tests: 43 files, 650 tests pass. `pnpm check`: see PR body.
- Owed: device row DV-back1 (adb KEYCODE_BACK on a leased Note 9, synthetic data): on Utility, Back returns to Home; with the preset editor open, Back closes the editor first; in a chat, Back goes to Home; on Home, Back shows the quit toast. It needs an APK build (`android-build` lease), not run in this session. The issue stays open until that row passes, so the PR says "Refs #1793".
- Not covered: Playground (selectedCharID < 0) Back, mouse-back and Esc for chat-to-Home (DD-040 names them; only Android Back is changed here).
- Next: no next stage.

## Stage 2 (2026-12-12): device row DV-back1

- Branch `claude/1793` restarted from origin/main `621fbe273`; records only, no code change.
- DV-back1 ran on Note 9 phone 1 with a debug APK of `621fbe273` and passed: Utility screen panels close first, then the screen goes to Home; chat goes to Home; Home is toast-then-quit. See MC-11290.
- Not covered: the leftovers from stage 1 (Playground Back, mouse-back and Esc for chat-to-Home) remain out of scope; Back on the Utility screen opened in Utility mode was not pressed separately (the screen is the same component as the Hybrid one that passed).
- Next: none. The PR closes #1793.
