# S5 Gate 1 amendments (carried by the orchestrator, 2026-12-06)

Gate 1 round 3 (`s5-gate1-r3.md`) returned [EDITORIAL]. Its findings O1-O5 are carried into implementation as amendments to `S5-PLAN.md` (v3, a delta on `S5-PLAN-v2.md`, itself a delta on `S5-PLAN-v1.md`, all deltas on PLAN.md v4 S5). Each coder brief pastes the items for its dispatch; the hand-back answers each as met / not met / amendment requested.

- G1 (O1, dispatch A): record a lost inner follow-up or `/setinput` for a deferred-only or setinput-only custom too, not only when an inner command also ran, so T5.31 invariant 2 and R-s5g hold (correction text in `s5-gate1-r3.md` O1).
- G2 (O2, dispatch A): the "Already ran" notice names the custom, not `/setinput`, for a setinput-only custom (or leaves it out of `ranBefore` when `slashNoticeLostInside` names it); state the choice in T5.31's oracle invariant 3.
- G3 (O3, dispatch A): bound T5.31 to a named catalogue of about 6-8 customs (each member alone; `send+setinput`; `send+reroll`; `setinput+reroll`; one nested 2 deep; one ending in `/preset zz`), like S3a's bounded generated test.
- G4 (O4, dispatch C): T5.30 asserts `/seance` follows every rank-1 built-in for `/se` (index 4), or uses `/mu` with custom `mute`.
- G5 (O5, records): M5.59 is observable only through a Settings edit during an awaited inner command; no row (impractical to stage). The custom test stays computed before the await.

Product answers folded: MC-8440 (Q1 A), MC-8441 (Q2 A), MC-8442 (E13 reading confirmed; R-s5f fallback dropped).
