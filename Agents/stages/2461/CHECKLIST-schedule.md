# Checklist for PLAN-schedule.md (from Gate 1, g1-schedule-r2.md); it wins over the plan
1. `cardLeftPermission` says "Left for you: the permission was turned off or the schedule was changed". `cardLeftFailed` when `judge` never ran; `cardLeftBusy` only for the wait that timed out and the busy checks.
2. MC-17473 says "no reply in progress", not "no work in progress". Two additions are design choices, not readings of the ruling: a delete stays a card while a popup editor is open over that character, and while other work of `hasWorkIn` runs in it.
3. `applyHybridCard` answers `ignored` also for reasons the table doesn't list: everything unlisted gets `cardLeftFailed`.
4. Load I/irisDeleteStamp.ts before the write step starts; that step can't wait.
5. If the stamp can't be built, refuse the suggestion with a true text.
6. Check for a private character before `applyHybridCard`: `readIrisCard` calls it `unusable`, which would settle the card.
7. `noteIrisCardLeft` drops the old cached card as `decide` does (`evictIrisCards`).
8. PR body, one more known limitation: the size checks before a run don't count the new [Note] lines until the note module was loaded once (at most three lines per reply with cards).
9. `cardLeftUndo` must not claim that the text was too long: say that this chat had no room for the old values (Gate 2 of PR 1, F3).
10. The project compiles with `"strict": false`: no joint early return that relies on null narrowing (PR 1, F1).
