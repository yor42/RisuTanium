# #2864 rulings: removed onboarding questions and options in Deleted items

Block MC-16600..16609. Continues MC-16330 to MC-16339 (`Agents/mc/studioq.md`). Asked through AskUserQuestion.

### MC-16600 — After a restore line, a removed option may be offered where it does not belong
Kind: product ruling
Recorded 2026-12-25. The first question said that the two questions are identical; Gate 1 round 3 showed that this was too narrow, so it was asked again the same day and confirmed. Both cases need the restore point's onboarding line.
- Two questions share an id (an imported card can bring that), their contents are equal at the moment the line is used, and the steps that showed both have left the 100-step history. A removed option can then be listed for, and restored into, the other question, also when that question was edited afterwards.
- An option is removed and the same one is typed again before the line is used. The removed one can stay listed, and Restore adds it a second time.

Undo is there for both. The maintainer chose "Accept and document it": the PR for #2864 names both limits. Rejected: listing an option after a restore line only when every matching earlier list gives the same answer, which hides more rows (compare MC-16339). Limits MC-16334 for this case only.
