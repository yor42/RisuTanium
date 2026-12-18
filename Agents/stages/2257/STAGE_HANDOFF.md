# STAGE_HANDOFF: #2257 sizing and design stage (docs only)

Stage: sizing and design for Hybrid v2 B1a/B1b (cross-chat Hybrid memory core). Branch `claude/b1design`, base origin/main 0684680ae. The PR carries `Refs #2257` and no closing keyword: the issue stays open for implementation.

## Completed

- `SIZING.md`: mechanism sizing, refuted premises (no per-message edit or delete in Hybrid; no file-context marker writer merged, so every existing chat counts as a legacy chat; the assistant `memory` flag has no consumer; the M1 classifier `memoryEligibility.ts` has no production caller; the MC-12898(k) boundary is not built), blast radius, stage split.
- `PLAN.md`: B1a and B1b plan with persisted format, scoping, consent, request path, board readiness, required tests and mutants.
- `GATE1-r1.md`, `GATE1-r2.md`: Gate 1 verdicts.
- `Agents/mc/b1design.md`: MC-13260 to MC-13269 (maintainer rulings, all the recommended option).

## Architectural decisions

- Two implementation stages, both Tier 2 with `opus-reviewer` at Gate 2: B1a (persisted container `db.utilityMemory`, writers, enable and consent flow, delete step registered from `bootstrap.ts`, backup contract) before B1b (pull-based recall into the Hybrid prompt). Neither depends on D2-1 or on MC-12898(k). No B1b2 or M1-W stage in this ticket.
- Storage route MC-12553 (one top-level config-root field). Lenient v1 reader; unreadable data kept, newer-build container inert (MC-350, MC-13265). Settings-only `.rtb` excludes, full `.rtb` keeps, `.bin` strips after a warning that names the notes only (MC-774, MC-13263, MC-13269); `.bin` import keeps the page's value.
- Recall only for a chat bound to an assistant and without a workspace; never the default assistant (MC-13232, MC-12897 item 2). One profile-wide legacy-chat choice; nothing legacy before `include`; dismissal stores nothing (MC-13231, MC-13260 to MC-13262).
- B1a and B1b ship dormant; switch, consent dialog and notes manager are B1c (MC-13264).

## Gates

- Gate 1: round 1 `opus-reviewer` [REJECT] (S1 to S5); round 2 fresh `opus-reviewer` [EDITORIAL], editorials applied.
- Gate 2: fresh `doc-verifier` [ACCEPT WITH CHANGES] (56 claims, 54 confirmed; two line-range text fixes applied), `GATE2.md`.

## Unresolved

- Caps, block budget and recall-count bounds are design defaults (MC-13265, QA-7); B1a's Gate 1 may tune them.
- Runtime cost of a per-send index on the Note 9 is unmeasured (follow-up F7).

## Next stage instructions

1. Lane A files implementation tickets for B1a and B1b (B1b depends on B1a) and the follow-ups F1 to F11 in `PLAN.md` section 9 that have no ticket.
2. The B1a session reads `PLAN.md` (sections 1 to 5, B1a rows of Expected files, Required tests and Mutants) and this file, re-checks the plan's Premises table against its own base, and starts from Gate 1 only if the base moved in a cited file; otherwise it implements against the accepted plan.
3. B1b edits `utilityConversation.svelte.ts` and `utilityPrompt.ts`: serialize it against any other ticket editing those files.
4. Ask the maintainer before starting either stage (MC-3621, MC-3622).
