# Checklist for PLAN-repeat.md (#3058 L46)

Gate 1 (`g1-repeat.md`) is `[EDITORIAL]`: the behavior is accepted. These points win over the plan.

1. **S/scheduleLedger.ts stays as it is** (finding F1, option a). A7, T10, M9 and the `lateMinutesFor` section are dropped. Known limit for the PR body: after a move to a zone further west, an "every few hours" schedule with a long late start can run times of that day again, late, that already ran before the move.
2. **T11** names the literal key `2027-03-14T02:00`, and also prepares at 06:30 UTC and expects `dueSlot`'s key of 07:05 UTC in that list (F2). Then it kills M3 as well as T8 does.
3. **T4** keeps both cases, 12:30 and 13:50. Only 13:50 kills M2.
4. **T15** turns CRLF into LF before it computes the blob ids; the checkout on Windows has CRLF.
5. **`cardOverDayLimit`** ends with "You can change it in Settings > Reminders and scheduled runs > Limits."
