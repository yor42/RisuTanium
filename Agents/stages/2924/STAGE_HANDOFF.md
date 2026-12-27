# #2924 + #2580 stage handoff

- PR: #3070, branch `claude/speakerown`, Tier 2, single stage. Lane A merges.
- Decisions: MC-16970 to MC-16979 (`Agents/mc/speakerown.md`); the block is used up.
- Architecture: `src/lib/Utility/readAloudState.svelte.ts` is the only owner of the speaker. Both views attach to it with their surface; `shownSurface()` says whose level applies. One record per reply (`settled`, `reading`, `held`) says what automatic reading still owes; only its setter clears it. `handOverReading()` marks the move from Quick Chat to the full chat (at most 5 s); every other end of Quick Chat stops the sound and marks the reply `quiet`. The engine's `streaming` and `final` events carry `quiet`; the run itself is not touched.
- Tray: Rust sends `desktop-window-hidden` after every hide or show of the main window; `followTray()` asks the window once at start; `trayState.svelte.ts` is the one page fact. `isPageVisible()` follows it. Saving, the keep-alive and schedules must not read it.
- Changed files: `git diff --stat origin/main...claude/speakerown`.
- Tests: CI green on 8b06ccfa1; the state of the last commit is on the PR. Windows and Note 9 rows: ROWS.md, all pass.
- Gate 1: [REJECT], then [EDITORIAL]. Gate 2 on 8b06ccfa1: [EDITORIAL], no blocker (GATE2.md). Its missing test is in 3afaeee06. No application code changed after the review.

Known limitations: the PR body lists them.

Leftovers
- #3050: a waiting question in a roleplay chat posts no notice in the tray.
- The cost of one early reading pass on a phone was not measured by itself (D1 of #2923).
- Test data on the PC, made by this session only: `%LOCALAPPDATA%\io.github.yor42.speakerown`, `%APPDATA%\io.github.yor42.speakerown`, `%TEMP%\risu-b715\speakerown`.

Next stage: none here. #2925 works on the same files: `begun()` counts sentences handed to playback on every session and is no sign of sound.
