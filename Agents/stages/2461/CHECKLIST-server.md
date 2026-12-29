# Checklist for PLAN-server.md (from Gate 1, g1-server-r2.md); it wins over the plan

1. S/runCardApply.ts: point 5 ("right before `apply`") is dropped. Points 1 to 4 and 6 and the two header sentences stay exactly as the plan has them. They are the ceiling agreed with lane A.
2. The limitation about the mark "no longer possible" covers every page that lost the take, not only one that freezes.
3. New mutant: `stopped()` left out of `check` (point 6). T30, second row, must catch it.
4. S/cardsIntake.ts reads the bodies of the later records before step b, so the 45 s and the take start afterwards. The schedules' state and the "Always" lists of step c2 are still read after the take.
5. `startCards` is called only when the listing holds cards records, and ignores an empty list, so that an empty one never replaces a newer one that waits.
6. "When the cards stop": a record that `stays` has no 15 s timer; it waits for the usual triggers.
7. A continued part on a server makes no suggestions: T15 stays, whatever irispause changes (agreed with lane A).
8. The project compiles with `strict: false`: a union does not narrow by a falsy test there.
