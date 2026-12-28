# Checklist for PLAN-pause.md (from Gate 1, g1-pause.md); it wins over the plan
1. T15 compares the landed text with one cut of the full reply for the same landed turn (same id, steps and cards), with a reply over the limit. A9 reads: the text is cut only by what the turn holds.
2. T10, with the turn limit off, suggests up to the limit and then one more. The extra one is refused with the size text, `full` stays unset, the question is stored, reads as `entry`, and lands. This is what kills M15.
3. `src/ts/process/utility/tests/advertisedForAppData.test.ts` pins the call of `loadAppData`. Update the pin to the exact new call, don't loosen it, and pin `suggests` with its `!serverFolder` there, too. irissrv changes the line above it.
4. The `owed` closure of the landing starts the apply first, then shows the notices, and is set when either exists. T12 or T14 has a row with a `report` that rejects: the card is still applied.
5. T1 or T7 also checks that the second request holds the note's block. Mutant M19: `userText` without the drafts.
6. T6, "off and on again", lets a later part with app data run in between, so that it also kills `pausedCards` answering that part's own epoch.
7. PR body, one more known limitation: if another reply starts in the same chat right after the landing, cards not yet applied stay with the reason "busy", as in ordinary runs.
