# #2924 + #2580: implementation checklist (MC-329)

The accepted plan is `PLAN.md` r2 (Gate 1 round 2: [EDITORIAL], `GATE1B.md`). These items are binding on top of it and win where they differ. Each coder answers every item of its stage as met, not met or amendment requested.

| # | Stage | Item | Source |
|---|---|---|---|
| C1 | S4 | Only the start or session that set the reply record may clear it: compare the record object, never clear in a plain `finally`. Test on the auto rig: a preparation is held, cover, release, return: exactly one `start`. A mutant that clears without the comparison fails it | N2 |
| C2 | S4 | Comments and tests state invariant 4 truthfully: nothing starts by itself in the tray, behind Settings, Studio and the manager, or with no surface attached. The phone sidebar and the Realm frame are not covers here | N3 |
| C3 | S5 | The manager also opens when `openFull()` rejects; the failure is logged | Advisory |
| C4 | S3 | T22 uses the exports of #3049 if that PR is merged by then | N4 |
| C5 | S4 | After #3049 is on main: one assertion in T13 or T17 that a reply silenced by Esc is still announced once | Advisory |
| C6 | S3 | The predicate beside `isPageVisible()` is one small function placed so that it does not touch the lines #3049 exports | N4 |

## For the PR body
- Known limitation, corrected: a reply sent in Quick Chat at "On demand" or "After each reply" is read when it finishes, not while it is written, also when the user has moved to a full chat set to "As the reply is written".
- Known limitation, added: a reply that finishes under the phone sidebar or the Realm frame is read there, as today.
- The restart of early work when Quick Chat opens is kept because it reads at the chosen time; MC-16979 rules only on whether a reply is read.
- The "Dependency on #3040" paragraph applies only while #3049 is not merged.

## Since the first coding stage started (2026-12-27)
- #3049 is merged (4796d8c35). C4 and C5 apply now. The PR body drops the "Dependency on #3040" paragraph: finished Hybrid and Utility replies post a notice in the tray.
- The maintainer's core rule of this day applies: automatic reading is opt-in, so there is one implementation review and one round of fixes with a short check of those fixes. What is left is one line each under known limits. Gate 1 is passed and is not repeated.
