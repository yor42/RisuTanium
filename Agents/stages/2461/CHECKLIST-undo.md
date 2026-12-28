# Checklist for PLAN-undo.md (from Gate 1, g1-undo.md); it wins over the plan
1. The fresh JSON copy of stored values stays, but its reason is different: it avoids sharing the proposal's objects and a throw on a later in-place edit. A frozen object does not break the `$state` proxy. Mutant M2 is killed by a direct assertion: no object of the stored member is frozen or identical to one in the proposal.
2. The order "stale before room" holds for settings, persona, preset fields and the template. A stale regex card may answer `no-undo-room`; that is accepted. T13 uses a settings card.
3. `undoUpperBound` must really be an upper bound: its `at` and `drop` count at least as many digits as they can get (old length plus the allowed changes). Test the empty old list with ten added scripts at the exact boundary.
4. Two cards on one field: a card offers Undo whenever the live value is exactly what it applied; with A to B, B to C, C to B both the first and the third do.
5. Room check: add `irisCardReserve` and `reminderCardReserve` to the turn size, use `entryGuardTripped(next, 2)` as sending does.
6. The kind of each preset field (number or text) for `readUndo` is a small literal in I/irisOwnedKind.ts, with a test that it agrees with PRESET_FIELDS, so that a settings Apply does not load the Studio graph (T26).
7. PR body, two more known limitations: `min_p`, `top_a`, `repetition_penalty` that had no value read "Changed since" after Undo and a restart; a preset regex list with a damaged row in the changed stretch can't be undone from the card.
