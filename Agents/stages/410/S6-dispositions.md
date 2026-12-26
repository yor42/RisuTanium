# #2586 and #2908 (#410 S6): orchestrator dispositions, 2026-12-26

| Matter | Disposition |
|---|---|
| Third consecutive Gate 1 reject | `S6-advisor-r2.md` followed: patch, no rewrite. Advisor changes and findings are dispositioned one by one in `PLAN-S6.md`, "Finding dispositions" |
| Gate 1 r4, EDITORIAL | T1 to T6 and both advisories taken ("Corrections after Gate 1 round 4") |
| Gate 2 of PR 1, EDITORIAL | Four comment corrections made in PR 1. Its idea to test that the clean-up does not store `bad`: taken in PR 2. Its idea to derive the hand-written stop lists of `tests_vectors.rs` from one Rust source: dropped, the closed unions on the page fail on an unknown code |
| Gate 2 of PR 2, EDITORIAL | F1 to F5 taken: three comments, DESIGN 2.3, the handoff. Its two ideas dropped: a row for the pull begin that drops the list of a Check (the same call as push and repair), and one more number in the report (an object that no kept sync names and this PC does not hold; nothing needs it) |
| Amendment request 2b (`syncOwnPacks.test.ts`) | Taken. The rows still assert that no root and no object went; the last line now expects exactly one sweep |
| Addition 2c (`unrepaired` in the report of Check) | Taken. Without it a repair whose new place does not open would appear nowhere |
| 2c: Check builds without a table | Taken. Slower, but nothing is sealed on the word of an earlier hash |
| DESIGN amendments | Applied with the plan's words. The doc-writer's list of leftovers was then worked in: old statements the new section 6 had dropped are back (order of root deletes, size check, more than one PC, strays), and tables, scenarios and mutant rows that still said "T and 2 sightings" now point to section 6 |

## Limitations carried by the PR body

1. After more than 8 days without a Sync that counted, the first Sync deletes no data. 8 days is the plan's number, not a ruling.
2. Moving an unreadable file aside waits as long as a delete, one Sync more than MC-16621 says.
3. Opening the clean-up can restart the waiting time of a file it sees in use.
4. An unfinished upload of another PC is protected only by the waiting time (inside MC-16620).
5. The rare cases E1 to E4 of the plan. A PC that still has the data uploads it again.
6. Check does not flush first: a message not saved yet is not seen as a source for a repair.
7. A text of 52 characters that looks like an object id, typed as a name, is reported as `missing` by Check. Nothing is lost.
