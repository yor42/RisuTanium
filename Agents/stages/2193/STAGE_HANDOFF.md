# #2193 / #2194 design stage handoff

Stage: design and sizing only (Tier 2, docs only, no application code). Session `subrun`, branch `claude/subrun`, worktree `.claude/worktrees/subrun`, base origin/main 8b8335347. One document covers both tickets so they stay consistent: [DESIGN.md](DESIGN.md).

## Completed
- Sizing (two investigator packets, session scratch), a designer plan, an MC-778 grilling pass, and three rounds of maintainer questions asked with AskUserQuestion. The answers are recorded in [Agents/mc/subrun.md](../../mc/subrun.md) as MC-13140..MC-13149. The block was full by then, so four later answers are dated addenda to MC-13142, MC-13146, MC-13147 and MC-13148.
- The maintainer's background direction (MC-13200..MC-13212, PR #2250, `Agents/stages/hybrid-v2/BACKGROUND-DIRECTION.md`) arrived during Gate 1 and is folded in.
- Gate 1:
  - round 1 [REJECT]: [g1-r1.md](g1-r1.md), 7 substantive findings, all in #2194;
  - senior-advisor challenge, PROCEED WITH CHANGES: [sa-r1.md](sa-r1.md); the controller routed the escalation to an Opus reviewer;
  - round 2 [REJECT]: [g1-r2.md](g1-r2.md), 3 substantive findings; the mechanism was reconsidered and the failing retry edge case was simplified with the maintainer (MC-13148 addendum);
  - round 3 [EDITORIAL]: [g1-r3.md](g1-r3.md); the editorials are applied in DESIGN.md.
- Gate 2: doc-verifier [EDITORIAL] ([g2-r1.md](g2-r1.md)): two wording corrections (feature completion vs ticket close; a `request.ts` citation), applied.

## Architectural decisions
- **#2193:**
  - SR-1 is one Tier 2 critical PR: an internal `delegate_task` tool with no card (MC-13140), workspace-free and pure tools only, behind a default-off switch;
  - the child is a linked `ToolLoopState` that shares the root's rounds, errors and budget, and works on any root, so a background parent can use it later (MC-13208);
  - a `readOnly` allow-list is enforced in `decideToolCall`;
  - at the limit there is one wind-down round and the parent keeps one reserved round (MC-13140(4));
  - no persisted change.
- **#2194:**
  - The final behaviour is genuine unattended execution on Android (MC-13202..13204). Stages B-1a and B-1b are milestones: a page-side runner that fires only while the app is visible (MC-13141), one shared schedule list with #2192 (MC-13145), and a device-local `consent/schedule-state.json` holding arms, a fire ledger and a seal.
  - Restore, import, a model change, a routed-model change, a format change or a URL change disarms (MC-13147 and its addendum).
  - Runs are forced-streaming and pre-capped tool-free. Retries are narrow (MC-13148 addendum).
  - B-2 consumes the N1 feasibility result. Model runs use inexact scheduling plus boot re-arm (MC-13146 addendum).
  - The scheduled-run feature is not complete until B-2 passes DV-7..9 (MC-13203); the #2194 design ticket closes on its own scope.

## Changed files (this PR)
- `Agents/stages/2193/DESIGN.md`, `STAGE_HANDOFF.md`, `g1-r1.md`, `g1-r2.md`, `g1-r3.md`, `g2-r1.md`, `sa-r1.md`
- `Agents/mc/subrun.md`

## Tests
None run. This is a docs-only design; CI skips `Agents/**`. The required tests, with their classification and mutants, are in DESIGN.md A7 and B8. The decision-index check passes (`update-decision-index.ps1 -Check`).

## Unresolved
- Named Gate 2 checks for the implementation PRs: G2-C2, C3, C4, C6 and C7 (DESIGN.md B8).
- The N1 result decides the B-2 mechanism and the stage-2 lateness bound; both go back to the maintainer.
- Dependencies for lane A: DESIGN.md "Dependencies (for lane A)" (N1, N4, N6, N8, N9, #2192, #2218, #2235). The staging freeze holds, and no new tickets are proposed.

## Next stage
- After the maintainer is asked, start #2193 SR-1 from DESIGN.md Part A. It needs no other ticket first.
- #2194 B-1a needs the shared-list writer ownership settled with #2192 (MC-13145: whichever lands first owns it).
- B-2 waits for N1.
- Each implementation PR runs its own Gate 2 with opus-reviewer.
