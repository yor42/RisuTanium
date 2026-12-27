Block MC-17040..17049. #2682, the Voyage Context 4 lore floor.

### MC-17040 — The Voyage Context 4 lore floor is measured now, and the maintainer runs the script with their own key, 2026-12-27

Kind: product ruling

- Tag: decision (maintainer answer to lane A via AskUserQuestion, 2026-12-27: "Measure it, I run the script"). Date: 2026-12-27.
- Decided: the session writes and tests the measuring script; the maintainer runs it with their own Voyage key and hands back only the numbers. No session reads, asks for, stores or uses the key.
- Derived, not asked: the set and script of MC-8128 and MC-8771 were kept only in a temporary folder on another PC. A new synthetic set is committed in `Agents/Tools/lore-floor/`, and Voyage Context 3 (recorded floor 0.39) is measured with it as the link to the older numbers.
- Related: `MC-8128`, `MC-8771`, `MC-14916`.

### MC-17041 — The Voyage Context 4 lore floor is 0.30, stricter than the rule's 0.25 on the new set, 2026-12-27

Kind: product ruling

- Tag: decision (maintainer answer via AskUserQuestion, 2026-12-27: "0.30 (Recommended)"). Date: 2026-12-27.
- Decided: `voyageContext4` gets the floor 0.30 in `LORE_DENSE_FLOORS`.
- Reason: the MC-8128 rule gives 0.25 on the new set, but Voyage Context 3 gives 0.32 there against its recorded 0.39, so the new set is easier and 0.25 would be looser than the other models' floors. At 0.30 Context 4 finds 39 of 40 matching entries in English and in Korean and lets 1 and 3 of 1,560 unrelated pairs through, about as strict as Context 3 at 0.39 (37 and 29 found, 1 and 1 let through).
- Rejected: 0.25, the rule as it is (40 and 40 found, 12 and 16 let through); 0.32, the rule plus the 0.07 gap (38 and 37 found, 0 and 2 let through).
- Closes the deferred part of `MC-14916`. The recorded floors of the other models are unchanged. Confidence: high (maintainer answer; one measurement on a small synthetic set).
- Related: `MC-8128`, `MC-8771`, `MC-8772`, `MC-14916`, `MC-17040`.
