# Stage handoff: #3012, the apps confirm the speech server for a voice without a voice name

PR #3025, branch `claude/voiceask`. One stage; nothing of #3012 is left for a later one.

## Decisions

- `MC-16860` (`Agents/mc/voiceask.md`): voices that got a speech server without a confirm in 0.1.4 or 0.1.5 stay as they are. `MC-16861` to `MC-16869` are unused.
- The apps use the rule of #2984: the sender is read from the stored connection, not from a usable voice. `SpeechSender.by` has the value `app` for the apps and for a plain web page; the stored route is ignored there.
- The confirm comes at the step that sets the server, not when the voice gets its name. A voice with a rate or language would otherwise be asked twice in a row.

## Changed files

- `src/ts/process/utility/speech/voiceAdapters.ts`, `src/ts/manager/voiceEdits.ts`
- Tests: `src/ts/process/utility/speech/tests/voiceAdapters.test.ts`, `src/lib/Manager/ManagerVoice.svelte.test.ts`

No text, no screen and no saved format changed.

## Checks

- Base `d62b8090d`: 21 new cases fail on their assertions and every guard passes. With the change both files pass (175 tests). 8 of 8 mutants killed.
- Gate 1, round 1: editorial, no substantive finding. A sweep of 4,680 results over a trial version found no unconfirmed way.
- Gate 2, round 1, on `b914e9e0a`: editorial, no substantive finding. A sweep of 10,395 results over the committed code found none either, and all 3,465 results for Node pages are the same as before. Its two corrections (one sentence of the PR text, this file) changed no code.
- Not run: a device.

## Open

- Known limitation, rare: after an address that the app refuses is saved and later corrected without a change of server, no confirm names the server. It was so before, also on Node pages. No issue is filed.

## For a later change here (for example #2924)

- A new way to set a voice, a connection or the default must go through `routeConfirm`, `profileEditConfirm`, `connectionEditConfirms` or `changeDefault`.
- `confirmLines` names a server from the sender on Node pages; in the apps and on a plain web page from the built voice (`to.destination`), or from the sender for a voice that cannot speak yet.
