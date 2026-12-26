# #2602: checklist beside the plan (Gate 1 round 1, `g1-r1.md`, [EDITORIAL])

The plan is `DESIGN.md` (r2). Where a line here differs from it, this line wins.

1. **E1, stages 3, 4, 9, 11.** `already` compares only with the rows of earlier parts, meaning the rows that were there when this part started. Rows of the current part are recorded, never compared. A first part refuses no repeat. Test: a first part under "Always" writes X, Y, X to one file and all three run. Mutant M33: compare with rows of the current part.
2. **E2, stages 5, 9, 11.** A record whose run was stopped always carries `noReply: 'stopped'`: Stop or the main switch during `again`, the switch off while an allowed change of question 2 or 3 is made, and the switch off while a change is made that still ends `ran`. In the last case no `continue` and no model request is sent. Tests: one row each in T13 and T40.
3. **E3, all stages.** The commits between stages 2 and 11 are not safe alone (a dead page leaves a `continuing` entry that no pass lands before stage 10; "Always" is not narrowed before stage 11). The PR is merged only as a whole. No extra switch is built.
4. **E4, stages 9 to 11.** T5 and every row that expects "no request" uses `goesOn` and an entry with a usable `run`. T20 uses a tested format too, so that only the missing `run` explains its result.
5. **E5, stages 3, 4, 9.** "Same arguments" hashes the text of `snapshotArgs` on both sides, never `argsJson`. T4 has a repeat with another key order.
6. **E6, stage 10.** The two late checks (conversation full, day tokens) run for a Deny too, after the claim, and land `denied/user` with `conversation-full` or `cap-tokens`. T16 gets the Deny case.
7. **E7, stage 7.** `chargeScheduleDay` answers an unreadable day, a seal or a failed write as its own result: the part then ends as interrupted and sends no request. The call with `last` never holds back a complete reply, whatever it answers. T17a: one row each.
8. **E8, stage 5.** The record builder sets `noReply: 'request-failed'` when it would write `paused-run` with `call: ran`, no body and no reason. Unit test at the builder.
9. **Stage 4.** Calls to outside servers are grouped by tool and server when they are stored, so many calls do not fill `run`.
10. **Follows from 9, server and stage 4.** A `called` row has an optional member `count`, a whole number of 1 or more; absent means 1. The window text "{server} ({count} calls)" needs it. The server checks and keeps it like the other members.

Known limitations to add to the PR list: `run` over 16 KiB at question 1 (ends without a reply); a move may give an existing file a name of the model's own under "Always"; the row "Answered. The run is continuing." stays until the next pass after a page or server died; a second runner page can land a running continuation as cut off.
