# #2925 stage handoff

- PR: #3077, branch `claude/voiceind`, Tier 1 (opt-in voice), single stage. Lane A merges.
- Decisions: MC-17190 to MC-17193 (`Agents/mc/voiceind.md`); MC-17194 to MC-17199 are unused.
- Architecture: the player and the manual reader report when a voice can really be heard: the engine's own start report for device voices, a running audio context for sound files. `readAloudState.svelte.ts` turns that into `readAloudUi.speaking`, the only thing `SpeakingMark.svelte` reads. The mark writes no state. The style is a member of the assistant's binding in the voice file, not of the shared voice; `voiceStyles.ts` turns it into the `instructions` of the speech request.
- Saved data: three new optional members in a binding of `consent/voice-profiles.json` (`style`, `styleText`, `speakingMotion`), format still v1. v0.1.5 and 0.1.6 keep members they do not know.
- Changed files: `git diff --stat origin/main...claude/voiceind`.
- Tests: CI green on ed4ad1192. One failed job was rerun once with the maintainer's permission (a 20 s timeout in `DataSyncFolderRow.svelte.test.ts`, "a chunk that cannot load ends in an error alert"; not on the flake list, passes alone, no file of this PR). Main has since fixed that test (2a19014f1), and the branch is merged with it. Windows and Note 9 rows: ROWS.md.
- Gate 2 on 596b36798: [APPROVE], no findings (GATE2.md). Its test gap is closed in 6f1db6cd3; no application code changed after the review.

Known limitations: the PR body lists them.

Leftovers
- The label "Animate the speaking mark" was called a matter of taste by the review and stays.
- Test data on the PC, made by this session only: `%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.voiceindtest`, `%TEMP%\risu-b715\voiceind`.

Next stage: none.
