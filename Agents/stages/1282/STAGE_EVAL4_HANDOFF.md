# #1282 stage handoff: A1 and A2 (2026-12-08)

**Completed:** branch `claude/1282-eval-ab`, PR with `Refs #1282` (no closing keyword; see the PR for the number). Plan stages A1 (eval4 offline arms) and A2 (judge1 harness plus small models). Stage B (one Note 9 row) is owed to lane A.

**Decisions:** MC-9250 to MC-9252 (`Agents/mc/1282-eval-ab.md`). Findings: `Agents/Findings-2026-12-08-1282-eval4-judge1.md`.

**Changed files:** new `Agents/Tools/approve-eval/eval4/**` (rules P, V, S2', detector scripts, weights.json, FROZEN.json, runs, selftest, README), new `Agents/Tools/approve-eval/judge1/**` (J1 render, fixtures, runner, scorer, models.json, runs, selftest, README, `.gitattributes`), the findings note, the MC file and this file. No `src/`, no locale, no existing harness file changed.

**Tests:** `eval4/selftest.mjs` 15 pass and `judge1/selftest.mjs` 18 pass; 9 and 7 scratch mutants each fail a test. `pnpm check` and CI do not cover `Agents/Tools`.

**Result (MEASURED, development bank):** A1+P+V+S2' 2/445 false approves at 160/211 approve-gold; D2 and D3 add nothing; small models on J1 are steerable (findings sections 1 to 3).

**Unresolved:** row B; A3 fresh bank (needs the maintainer's Korean-slice review first, D7, and the `fileChars` item field); S1 may start after this; S2 needs the Gate 1 round-3 amendments in its brief; S3 waits for the arming gate.

**Next stage instructions:** do not re-run these arms. A3 re-authors P, V and the scan rules blind to the failures, on a new seed and a new held-out writer, frozen before the first call.
