# STAGE_PRB_HANDOFF #1234 PR B (chevron lever)

PR: from `claude/1234-pr-b` (Refs #1234, no closing keyword; lane A and the maintainer close). Base origin/main e33c2a63b (contains PR A 402c97415 and the PLAN-4 merge). Decisions: MC-7670..7673 (`Agents/mc/1234-prb.md`); plan `Agents/stages/1234/PLAN-4.md` (Gate 1 passed in PR #1326).

## What changed
- `src/lib/Studio/StudioPromptItemCard.svelte`: the open/closed ChevronDown/ChevronRight swap is one always-mounted `ChevronRightIcon` with `group-aria-expanded:rotate-90`; the toggle button gains `group`. No transition, no `en.ts` key, `ChevronDownIcon` import removed.
- `src/lib/Studio/StudioPresetTemplate.staging.svelte.test.ts`: PR A's W17 helper (asserted `lucide-chevron-down`) rewritten to the right glyph, the token and `aria-hidden` plus `aria-expanded` per frame; CH1 (svg node identity across open, waves, close), CH2 (one aria-hidden svg, aria wiring), CH3 (right glyph both states, token, `group`, no transition without `motion-reduce:transition-none`).
- `docs/design/studio/PRESET_TEMPLATE_SPEC.md`: Phone header bullet describes the one icon turned a quarter clockwise.
- Not built: PR B2 (forced-layout lever), it waits on P4-0 and B2-0.

## Evidence
See the PR body and lane A message for gate verdict, test counts and PC results (filled at close of the session; PC report `%TEMP%\risu-pc-1234\prb\report.md`, not committed).

## Unresolved / next
- P4-0 (Note 9 attribution run) and S12-B (N = 5, after the last built PR) run in other sessions (MC-7671, MC-7672); PR B owes no device row.
- B2 (K1-K3) starts only after P4-0 and B2-0 and a maintainer ask (MC-3621/3622).
