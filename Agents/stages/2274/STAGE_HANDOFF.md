# STAGE_HANDOFF: #2274 Assistants & presets manager (design stage)

Date 2026-12-18. Session: #2274 ticket session, worktree `.claude/worktrees/mgr`, branch `claude/mgr`, base `origin/main` b832fc921 (fast-forwarded from 4ccf23932 during the stage; B1a #2275 and homeq #2272 merged meanwhile). At Gate 2 `origin/main` had moved on to 6ec4477d5 (#2278 sr1 and #2281 D1-2b merged); the docs touch none of their files. Docs-only PR, `Refs #2274` (no closing keyword: implementation waits for maintainer approval of the plan).

## Completed

- `Agents/stages/2274/SIZING.md`: Tier 2 sizing (premises P1-P17 with file:line, subsystems, reconciliation with in-flight work, stages).
- `Agents/stages/2274/PLAN.md`: designer plan, revision 5 (stages M1, MT, M2, M3, M4; acceptance scenarios, required tests with labels, mutants, PC and device rows, restrictions, ticket table, finding dispositions).
- `Agents/mc/mgr.md`: MC-13370..13374 (maintainer direction from the staging brief), MC-13375..13379 (rulings after sizing), MGR-R1..R12 (rulings after the block was used up; lane A assigns MC IDs at fold).
- This file.

## Architectural decisions (all maintainer-ruled; see `Agents/mc/mgr.md`)

- The manager is its own full-screen cover surface with a new `manager` theme area; list and editor, one pane at a time on phone; hidden on Node pages (MC-3370, MC-13379).
- A preset stores optional connection pin and sampler/thinking overrides, per-field global fallback, no migration (MC-13375). The pin covers reverse-proxy and custom-endpoint connections only (MGR-R7); a reverse-proxy pin carries its own request model and format (MGR-R12). The pin is resolved once at request entry with a format allowlist (OpenAI-compatible, Anthropic, Google), its key is final, and an unresolved pin refuses the send with a named reason and a button (MGR-R1, MGR-R10). Vertex stays global (MGR-R2). Pinned presets count tokens locally (MGR-R8). Caller side: one preset resolver and one request wrapper in Utility hold the only `PresetCopy` literal and the only `requestChatDataMain` call (three-reject escalation).
- One assistant record serves Utility and Hybrid; its own persona overrides the preset's and is sent only in Hybrid (MC-13372, MC-13376). One persona rule for every Hybrid start from an assistant, including Home; Quick Chat opens unbound and startup resume acts as if off when no persona exists (MGR-R4, R6, R9, R11).
- New Chat only picks; picking opens an empty chat with the composer (MC-13373, MC-13377). Workspaces stay a per-chat pick (MC-13378).
- Assistant delete only through `deleteAssistant`; duplicate copies setup only (MGR-R3); deleting an in-use preset warns with names (MC-13379).
- The manager's assistant view is B1c's F6 host (MC-13374, `Agents/stages/2268/PLAN.md` section 1); the A3 switch appears in the manager and stays in Settings (MGR-R5).

## Gates

| Gate | Reviewer | Report (scratch) | Verdict | Disposition |
|---|---|---|---|---|
| Grilling (MC-778) | fresh Sonnet adversarial-reviewer | `grill.md` | 6 questions | asked: MGR-R1..R5; G-1, G-4 settled by MC-13373, MC-13371; rest designer-routine (revision 1) |
| Gate 1 round 1 | fresh opus-reviewer | `gate1-r1.md` | [REJECT] F1-F6 | revision 2; MGR-R7, MGR-R8 asked; F5 resolved by keeping today's preset switching |
| Gate 1 round 2 | fresh opus-reviewer | `gate1-r2.md` | [REJECT] S1-S7 | second reject: mechanism reconsidered, maintainer offered a simplification (MGR-R10, MGR-R11); revision 3 |
| Gate 1 round 3 | fresh opus-reviewer | `gate1-r3.md` | [REJECT] F1 (Compact now drops the pin; verified at `utilityConversation.svelte.ts:2049`) | third consecutive reject: senior-advisor escalation (`advisor.md`): keep mechanism, caller-side structural guard; MGR-R12 asked; revision 4 |
| Gate 1 round 4 | fresh opus-reviewer, scoped to the delta | `gate1-r4.md` | [EDITORIAL] E1-E5 | revision 5 applies E1-E5; editorial closure checked by doc-verifier (below) |
| Editorial closure + Gate 2 (docs) | fresh doc-verifier | `gate2.md` | [EDITORIAL], then [APPROVE] after closure | Part A: round-4 E1-E5 applied as fixed; Part B: SIZING P1-P17 hold (moved line cites only), mgr.md consistent with PLAN; four stale facts (D1-2b PR #2281 merged, B1b PR #2283 open, revision number, main moved) corrected and re-verified by the same verifier |

Scratch reports live under `%TEMP%\risu-b715\mgr\` on the session host; the dispositions above are the durable record. `pwsh -NoProfile -File .claude/scripts/update-decision-index.ps1 -Check` exit 0 (MC-13370..13379 listed pending; MGR-R1..R12 have no MC IDs yet).

## Unresolved issues and notes for other tickets

- **B1b (#2267) and lane A (plan O-4):** `memoryEligibility.ts` is Hybrid-only; with M4, bound Utility conversations need a stated recall and interceptor exposure (MC-13372). D1-3 takes the bound subject from the binding, regardless of mode. The campaign-map line "Utility slice: no persistent assistant identity" is overturned by MC-13372.
- **Scheduled runs (#2193):** `pinnedEntry` stays pure and exported so `requestTargetIdentity` can key on the resolved target (lane A advisory).
- M2 and M4 recommend a senior-advisor challenge before implementation (expensive to reverse).

## Next stage instructions

1. Lane A files the tickets in the plan's "Proposed implementation tickets" table (M1, MT, M2, M3, M4) after the maintainer approves the plan; B1c-1..3 (#2268) follow M3 and MT.
2. Each ticket session reads `Agents/stages/2274/PLAN.md` (its stage section, invariants, acceptance, tests, mutants) and `Agents/mc/mgr.md`, re-cites line numbers against its own base, and runs its own Gate 1 at the stage's breadth (the plan names the route per stage).
3. Order: M1 first (no in-flight overlap); MT and M3 after M1; M2 after M1 (rebase after B1b PR #2283); M4 after M3. B1b was gated Hybrid-only before this plan, so M4 or a B1b follow-up states recall for bound Utility conversations (plan O-4).
