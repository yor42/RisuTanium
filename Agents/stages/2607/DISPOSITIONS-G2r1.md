# Gate 2 r1 dispositions (#2607), orchestrator

Verdict [REJECT] (g2-r1.md), substantive round 1. All findings accepted; fix in this PR.

- S1: reword, no behavior change (the card keeps prefilling "May use tools" from the item). New en `cardToolsNote`: (assistant) => `Nobody is present when it runs. It uses the tool permissions ${assistant} has in its settings on this server. A restore clears these permissions, and the run stays off until you turn it on again.` No reference to "File operations". Pin the exact rendered text in ScheduleRunCard.svelte.test.ts. Check against source that "the run stays off until you turn it on again" is true after a restore (restore clears the arm; the row needs confirmation). If it is not exactly true, adjust the sentence to what is true and say so in the report.
- S2: add a `prepareRun` test through the real conversation store (no mock): no bound assistant gives `assistantName: null`; a bound named assistant gives that name. Must kill mutant Q (`assistantName: assistant?.name ?? ''`); run Q and record the kill.
- E1: split the turn-off note. `cardToolsOffNote` stays for hosts without tools. New key `cardToolsOffNoteNoAssistant`: "This conversation has no assistant, so tool permissions can't be set here. Turn this off to run the schedule without tools." Card picks by branch (toolHost false vs toolHost true with no assistant). Test both texts.
- E4: an assistant whose name is null or empty: use the app's existing fallback display name for an unnamed assistant if one exists (find it in the assistant UI/source); if none exists, treat it as no assistant (`assistantName: null`). State which in the report; test it.
- E2: translator fixes ko `cardFilesNote` to use 워크스페이스 (after the coder).
- E3: restore the final CRLF at end of `src/lib/Utility/ScheduleRunCard.svelte.test.ts` and `src/ts/process/utility/schedules/tests/runCommandsStateFile.test.ts`.
- E5: PR body states the tests are mutant-demonstrated, not base-demonstrated.
