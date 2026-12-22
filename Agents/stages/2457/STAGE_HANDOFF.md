# #2457 / #2460 design stage handoff (nodews-design, 2026-12-22)

## Completed

Docs-only design PR from branch `claude/nodews-design` (base `origin/main` 8262c0059). Closes the sizing tickets #2457 and #2460; the build continues in the stage issues below.

Files:
- `Agents/stages/2457/DESIGN.md` (r7): plan of record. Node server-owned assistant workspace (W1a, W1b, W2a, W2b), Utility/Hybrid-on-Node readiness matrix, HTTP MCP through the Node server (M1, M2), acceptance, required tests, mutants, failure scenarios, build order, the S3b/S4a requests R-1..R-8 (PR #2614).
- `Agents/stages/2457/SIZING.md`: investigator sizing evidence (input, not accepted on its own).
- `Agents/stages/2457/ADVISOR.md`: senior-advisor challenge of r1 (security boundary, journal, restore); dispositions in DESIGN.md.
- `Agents/stages/2457/g1-r1.md` .. `g1-r4.md`: Gate 1 verdicts (opus-reviewer, fresh each round): r1 [REJECT] (3 substantive), r2 [REJECT] (2 substantive: root rules on literal paths, restore-clear with a refused root), r3 [EDITORIAL], r4 delta review [EDITORIAL]; r7 applies r4's editorials (verified by the orchestrator: dispositions section, S3b row split, alias, citation, load-once rule).
- `Agents/stages/2457/DELTA-r6.md`: delta note reviewed in r4.
- `Agents/mc/nodews-design.md`: MC-14760..14769 and nodews-design-P1..P4 (block exhausted; P-IDs for lane A to renumber at fold if wanted).

## Architectural decisions

- Address model A: an implicit per-assistant root (`node-workspace:<uuid>`, scope `assistant:<uuid>`) used by the existing seven root folder tools; no grant-alias/handle model on Node.
- Server: engine module (path grammar, link refusal, realpath containment, rename-based atomic writes, per-workspace queue, caps) plus `/api/workspace/*` routes; root `save/__workspaces` overridable by env, compared on real paths (MC-14760 supersedes MC-14694's location); switch state in `save/__workspace-state.json` with `{at, epoch}` rows (R-1, needed by S3b-1b #2608); switch routes work while the root is refused.
- Page: Node FolderBackend behind a factory seam; Undo journal stays in the byte store with conditional writes and grace (MC-14762; runner writes admitted by S3b-2 under QS-4 (a)); deny rules and hooks of a run's virtual workspace judge the assistant folder (P1).
- HTTP MCP on Node through a dedicated server route (MC-14768); slots keep refusing `${NAME}` (P2); OAuth deferred (P3).

## Build tickets (filed 2026-12-22)

Order: W1a #2615 and M1 #2619 (any time; serialise server.cjs with S3a), W1b #2616 (after W1a and S3a-1 #2452), M2 #2620 (after M1), W2a #2617 (after W1b), W2b #2618 (after W2a; before S3b's Node file tools, MC-14691; S3b-1b #2608 after W1b, W2a, W2b), then #2571 and S4b #2455, then #2621 (remaining readiness rows, after S4b).
Follow-ups: #2622 browser panel (MC-14763), #2623 server stdio MCP (MC-14767), #2624 Undo history list (MC-14769), #2625 MCP OAuth on Node (P3), #2626 per-workspace journal caps (P4).

## Unresolved

- Before W1b: the name of S3a-1's merged runner-key predicate.
- Before W2a and M2 plans: the location survey listed in DESIGN.md "Open items".
- Lane A: fold MC-14760..14769 and P1..P4; note MC-14694's location part is superseded; add the new issues to board 1.

## Next stage

Each build ticket starts in its own session and worktree from lane A's staging prompt, reads DESIGN.md (its section and tests) and this file, and runs its own Tier 2 Gate 1 with an opus-reviewer.
