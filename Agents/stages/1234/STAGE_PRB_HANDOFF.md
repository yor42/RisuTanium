# STAGE_PRB_HANDOFF #1234 PR B (chevron lever)

PR: from `claude/1234-pr-b` (Refs #1234, no closing keyword; lane A and the maintainer close). Base origin/main e33c2a63b (contains PR A 402c97415 and the PLAN-4 merge). Decisions: MC-7670..7673 (`Agents/mc/1234-prb.md`); plan `Agents/stages/1234/PLAN-4.md` (Gate 1 passed in PR #1326).

## What changed
- `src/lib/Studio/StudioPromptItemCard.svelte`: the open/closed ChevronDown/ChevronRight swap is one always-mounted `ChevronRightIcon` with `group-aria-expanded:rotate-90`; the toggle button gains `group`. No transition, no `en.ts` key, `ChevronDownIcon` import removed.
- `src/lib/Studio/StudioPresetTemplate.staging.svelte.test.ts`: PR A's W17 helper (asserted `lucide-chevron-down`) rewritten to the right glyph, the token and `aria-hidden` plus `aria-expanded` per frame; CH1 (svg node identity across open, waves, close), CH2 (one aria-hidden svg, aria wiring), CH3 (right glyph both states, token, `group`, no transition without `motion-reduce:transition-none`).
- `docs/design/studio/PRESET_TEMPLATE_SPEC.md`: Phone header bullet describes the one icon turned a quarter clockwise.
- Not built: PR B2 (forced-layout lever), it waits on P4-0 and B2-0.

## Evidence
- Gate 2 (fresh native Sonnet adversarial-reviewer): [APPROVE], no substantive finding; one EDITORIAL note (jsdom proves class structure only, the screenshot row covers the visual). The reviewer re-ran MCH1-MCH6 on a scratch copy: each killed by the tests the plan names; base fails CH1, CH3, W17 and passes CH2. Tailwind 4.3.3 emits `.group-aria-expanded:rotate-90:is(:where(.group)[aria-expanded="true"] *){rotate:90deg}`.
- Session runs: StudioPresetTemplate suites plus areaParts, StudioPresetAdvancedForm.provider, localeParity and fieldRegistry: 10 files, 524 tests pass; `pnpm check` (8 GB heap): 0 errors.
- PC before/after (MEASURED, PC best-case hardware, direction only; the machine was loaded by an APK build and two svelte-check runs; report `%TEMP%\risu-pc-1234\prb\result.md`, not committed). Busy through wave frame 7, medians of 5 interleaved runs, PR A vs PR B: 1x 95 vs 82 ms (-14%), 2x 287 vs 234 ms (-18%), 3x 468 vs 407 ms (-13%, one B outlier run). Body/colour gaps: no harm at 1x and 2x; 3x inconclusive (one B outlier, other B runs not better than A), as the plan says the lever is wave-phase only.
- Real build in dark, Light and the built-in Banana Cocoa pack: one aria-hidden svg, `rotate` computes to 90deg open and none closed, colour equals the title text. Tailwind 4 emits the `rotate` property, so `getComputedStyle().transform` is `none` in both states; check `rotate`. Screenshots in `%TEMP%\risu-pc-1234\prb\shots\`: closed points right, open points down, no clipping.

## Unresolved / next
- P4-0 (Note 9 attribution run) and S12-B (N = 5, after the last built PR) run in other sessions (MC-7671, MC-7672); PR B owes no device row.
- B2 (K1-K3) starts only after P4-0 and B2-0 and a maintainer ask (MC-3621/3622).
