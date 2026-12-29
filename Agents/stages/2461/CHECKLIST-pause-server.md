# Checklist for PLAN-pause-server.md (from Gate 1, g1-pause-server.md); it wins over the plan

1. The open product question is settled by MC-17610: a paused run counts as of its first question (`createdAt` = `entry.storedAt`), as the plan has it.
2. `CREATE_REQUEST_BYTES` in S/schedSteps.ts keeps its value; don't raise it. Only its comment changes: it is the limit of a request without its cards.
3. The header of N/scheduleOutbox.cjs says that the runner page produced each record. The server now builds the cards record of a landing itself; say so there.
4. M11, first half (cards appended before the reply) must fail P7, the row with one free place. Second half (cards in the `exists` branch) must fail P8, whose repeated finish hands over `cards`.
5. P15, first row: the newer v2 record's schedule is armed with the switch, its epoch is the assistant's, and its card would otherwise be tried. Only `replied: false` keeps it from counting.
6. P11 gets one more row: a run stopped while its question is being stored (`endStopped` with cards).
7. One more known limitation for the PR: the first question's time is the server's clock, an ordinary run's the hidden browser's. If the clocks differ, two runs close together can be ordered wrongly.
8. This part replaces item 7 of CHECKLIST-server.md ("A continued part on a server makes no suggestions") and item A10 of PLAN-pause.md.
