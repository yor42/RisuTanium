# doc-lore-spec stage handoff

Docs fix, no issue. `docs/design/chromemory-spec.md` now matches Lore Plus S1 (PR #1393, merge a197f7f64; MC-8100..8105): `lorePlus` plus `useExperimental` are the only lore recall gate, independent of engine, `effectiveMemory` and `shadow`; `searchLore` stays in saved data but is unread; pick limit is 3 in code.

- Changed: `docs/design/chromemory-spec.md` only (sections 3.1 settings and running condition, 4 step 8, 5.4, S4 stage row, N6/F1/F2/F5 rows, I1 row, Index tab row).
- Other `searchLore` mentions: only src code (settings.ts, export/tests) keeping the legacy field; docs/wiki has none.
- No test under src reads chromemory-spec.md. `validate-workflow.ps1` fails on pre-existing archive-pin mismatches (Agents/Live-State.md, AGENTS.md, Agents/Phase2-Handoff.md), unrelated to this diff; `update-decision-index.ps1 -Check` lists only pending MC entries from other PRs.
- Gate 2: doc-verifier doc-lore-spec-g3, all claims verified; two leftovers it found were fixed.
- Next stage: none.
