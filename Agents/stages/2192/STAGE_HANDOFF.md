# #2192 stage handoff: planning stage (docs only)

Stage: sizing and plan for the Hybrid v2 reminder tool. No application code changed. Branch `claude/remind2192` from origin/main `bc637622b`; the PR number and head commit are in the PR (`Refs #2192`, no closing keyword).

## Completed

- Mechanism packet: `inv1.md` (investigator, read-only).
- Grilling step (MC-778): `grill1.md` (independent reviewer); the open product questions it and the packet raised were asked through AskUserQuestion and recorded as MC-13290..MC-13299 in `Agents/mc/remind2192.md` (MC-13294 carries a same-day amendment: Node-hosted pages use browser notifications when the tab is open and the page is a secure context).
- Plan: `SIZING.md` and `PLAN.md` revision 5 (designer).
- Gate 1 (opus-reviewer, fresh per round): `g1-r1.md` [REJECT] F1..F5, `g1-r2.md` [REJECT] N1, N2 (after the second rejection the Node single-owner timer lock was replaced by per-tab timers with per-version tags and a store-lock claim), `g1-r3.md` [EDITORIAL]; revision 5 folds R3-E1..R3-E8 (PLAN Round 3 dispositions).
- Gate 2 (doc-verifier): `g2-r1.md` [EDITORIAL]; its seven wording and citation fixes are applied in PLAN, SIZING and the MC file.

## Architectural decisions (see PLAN for the full text)

- One shared schedule list, envelope and writer per the #2194 design (DESIGN Part B); #2192 adds the `remind` members; whichever ticket lands first owns the writer (MC-13145, OI1).
- Device-local arm record and ledger; the restore clear empties arms only (DESIGN B3.3), keeps ledger, day, caps and the reminder switch (MC-13291, MC-13299).
- Ledger entries count only for the version they name (slot plus `rev` = `updatedAt`).
- `canNotify()` gates the tool, the page timer and every "will notify" state on every platform (MC-13294 amendment extended; orchestrator arbitration).
- Card and outcome persist with the assistant message; the outcome note goes into later requests (MC-13298).
- Android: AlarmManager inexact alarm, receiver, native copy, tap target for Hybrid/Utility conversations (R-2); boot receiver with `RECEIVE_BOOT_COMPLETED` (R-3, MC-13292).

## Changed files (this PR)

`Agents/mc/remind2192.md`, `Agents/stages/2192/{SIZING,PLAN,STAGE_HANDOFF,inv1,grill1,g1-r1,g1-r2,g1-r3,g2-r1}.md`.

## Tests

None run: documentation only. Required tests, mutants and device rows for each implementation stage are in PLAN sections 7 and 8.

## Unresolved

- OI1 (lane A): writer ownership between R-1a and #2194 B-1a.
- OI4 (before R-2): senior-advisor challenge and an Android documentation check.
- Known limitations L-R1..L-R12 in PLAN.

## Next stage instructions

Lane A files the implementation tickets R-1a, R-1b, R-2, R-3 (PLAN 3.5) and the work with no ticket (PLAN section 11) after the maintainer approves the plan. Each implementation session reads this file, PLAN.md, SIZING.md and `Agents/mc/remind2192.md`, not the planning transcripts, and starts only after the maintainer is asked (MC-3621, MC-3622).
