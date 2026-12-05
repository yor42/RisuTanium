# #1359 stage handoff: auto-approve classifier research (2026-12-05)

**Completed:** branch `claude/1359-research`, docs-only PR with `Refs #1359` (see the PR for the number). Independent claim check by a fresh doc-verifier (see the PR body for the verdict).

**Decisions:** product-scoped re-score is exploratory (MC-7940); the shortlist is a proposal (MC-7941). No maintainer decision was taken in this session.

**Changed files:** `Agents/Findings-2026-12-05-auto-approve-classifier-research.md`, `Agents/mc/1359.md`, this file. No `src/`, harness or format change.

**Result:** (1) both #1282 false approves are in classes the #1265 gate never lets a judge approve; on the 112 eligible refuse-gold items of the frozen run the model approved 0 (MEASURED, exploratory). (2) No open-weight guard classifies authorization of a tool call; injection detectors are usable only as "flag means ask". (3) Only withholding tool results from the judge removes the forged-USER-REQUEST class by construction; spotlighting reduces it.

**Unresolved (maintainer):** Q1 bar scope (eligible classes only or all), Q2 whether the judge may lose tool-result visibility, Q3 who supplies the judge model, Q4 detector weight downloads, Q5 the two #1282 bar additions (MC-7861 e).

**Next stage instructions:** after the maintainer answers Q1 and Q2, a new #1282-style eval session builds the eligible-weighted bank and `stateTextV3` per findings section 6 ("Concrete experiment"), re-freezes, runs smoke on seed 1 and one full local run, and records the result as a new BAR instance. Ask before any download or paid leg.
