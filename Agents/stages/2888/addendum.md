# Addendum to plan-r4.md (orchestrator, 2026-12-25)

Gate 1 round 3 returned [EDITORIAL] (`gate1-r4.md`): no substantive finding. `plan-r4.md` is the accepted plan with these corrections, which win where they differ.

1. **Notice first is confirmed.** The pre-check answers `older-gone` before it reads copies or hashes files. A changed kept file gives the changed-files panel after "Undo the rest".
2. **E1.** In `start` and `startGrant`, when the scope has `rest`, the open panel is dropped directly after `flight = true`, so Cancel can't stay on screen while the confirmed undo runs. G10 (both functions) and U4 assert that the panel is gone right after the press.
3. **E2.** Mutant M14d reads: "the `older-gone` answer pins the scope and sets `keepPins`, or keeps a ticket".
4. **Busy.** "Undo the rest" is also off while any Undo runs on the page (`folderUndoBusy()`), because a press would do nothing. One row in U4b, mutant M33: the busy condition removed. The conflict panel's buttons stay as they are.
5. **Not in this ticket.** A changed-files panel left open on a full history can cost later changes their copies, as today. A follow-up issue is filed at closeout.
