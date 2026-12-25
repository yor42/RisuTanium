# #2901 stage handoff (2026-12-25)

One stage, one PR (branch `claude/oomloop`). Tier 2. The fix is commit `79ab1cd7b`; what follows it is records and merges of main. Decisions: MC-16260 to MC-16266 (`Agents/mc/oomloop.md`). Cause and evidence: `SIZING.md`. Design: `PLAN.md` (r3, with the Gate 1 items at its end).

## Cause
The app remembered the last character the moment it was selected, before its chat had rendered. A chat that runs the page out of memory was therefore reopened by every start, which killed the page again.

## Design
- The launch forgets the remembered character just before it reopens it, and puts it back if nothing was selected.
- A chat the user opens is remembered once it has opened. The check runs every 500 ms, and also when the chat is used.
- A chat the launch reopened is remembered again only once it has opened and was used: a touch, a key press, a scroll, or leaving the app (MC-16260).
- "Opened" means that the message list is in the document, no message body is still waiting for its parse, the chat surface is shown, and the chat is not an archived one still loading. Message bodies report a waiting parse through `takeRunWait` in `rowBodySettle.ts`. A body must take the wait on every pass of its effect, not only the first, or a reused first message counts as opened too early.
- Only `localStorage['risutanium.character.last']` is affected. Characters, chats, settings and backups are neither read differently nor written.
- `leaveFlush.ts` holds the leave callbacks that were in `saveOnHide.ts`, so the launch code can use them without importing the save code.

## Changed application files
`src/ts/lastCharacterRestore.ts`, `src/ts/gui/rowBodySettle.ts`, `src/lib/ChatScreens/ChatBody.svelte`, `src/ts/process/leaveFlush.ts` (new), `src/ts/process/saveOnHide.ts`. Comments only: `src/ts/lastCharacterMemory.ts`, `src/ts/android/launchTarget.ts`.

## Results
- Gate 1: round 1 [REJECT] (a reused first message counted as opened; a missing device row), round 2 [EDITORIAL].
- Gate 2: round 1 [EDITORIAL], no substantive finding. Its wording items and five extra tests were applied afterwards; each new test fails under its own mutant.
- 52 of the ticket's tests fail on the code before the fix.
- Final checks on the merged tree: see the PR.

Phone, one Note 9 (Android 10), synthetic data, fixed build from `79ab1cd7b`:

| Row (rows in PLAN.md) | Before the fix, classic chat screen only | With the fix |
|---|---|---|
| U1: update over the old build with the deadly chat remembered | not applicable | 1 page death, then Home |
| DV1: start with the deadly chat remembered | 4 deaths in 200 s (measured in the sizing) | classic and new screen: 1 death, then Home |
| DV2: tap the deadly chat on Home | 4 deaths in 200 s, looping | classic and new screen: 1 death, then Home |
| DV3: tap it, stop the app while the page is frozen, start | 2 deaths in 100 s | classic: 0 deaths, Home |
| DV11: the launch reopens it, stop the app while frozen, start | 2 deaths in 100 s | classic and new screen: 0 deaths, Home |
| DV4: open a normal chat, stop the app, start | not run | classic and new screen: reopened |
| DV5: reopened normal chat, not touched, Home key, stop, start | not run | classic: reopened |
| DV6: reopened normal chat, not touched, stopped on screen, start | reopened | classic: Home (MC-16260) |
| DV8, DV9, DV10: backup save sheet, Studio, moving the deadly card to Trash, all from Home | not run | classic: work, 0 deaths |

The first attempts of DV3 on the old build and DV11 on the fixed build were invalid: the helper missed the freeze and never stopped the app. Both were run again; the table shows the second attempts.

Desktop, debug build from `51d05654a`: closing the window with an unused reopened chat reopens it (2 of 2). Killing the whole process tree leads to Home (2 of 2). Killing only the host process reopened the chat (1 run), probably because the WebView still shut down in order; that reason was not shown.

## Known limitations
- Tapping such a chat still ends in one page death without an explanation: #2904 (scope cut MC-16262).
- A normal chat is not reopened if the app is killed within a few seconds of opening it (MC-16261). On the Note 9 the character was remembered 6 to 7 s after the tap.
- The accepted exceptions are MC-16263, MC-16264 and MC-16265.

## Observations, not part of this ticket
- After Back from the Android save sheet the screen stayed blank until a tap, without a page death. The same was recorded on 2026-11-28 (`Agents/Findings-2026-11-28-note9-run.md`). The old build was not compared in this run.
- The startup resume into Hybrid was traced in source only: it shows turns as plain text and does not run the CBS parser, so this cause cannot occur there.

## Open
- No device row is owed. The 0.1.3 test build of this fix is still installed on the Note 9 `29f3cde9193f7ece`, with its data cleared.
- Next: lane A merges on green CI and removes the worktree. #2904 is the follow-up; it can rely on the next start showing Home after such a death.
