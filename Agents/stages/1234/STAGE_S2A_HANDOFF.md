# STAGE_S2A_HANDOFF #1234 PR A (staged open of the headers)

PR: from `claude/1234-s2a` (Refs #1234, no closing keyword). Base origin/main add410f1f. Decisions: MC-7590..7591 (`Agents/mc/1234-s2a.md`); plan MC-7570..7573.

## What changed
- `frameStager.ts`: option `endFrame` (read after each step; true ends the frame loop, more work still requests the next frame).
- `StudioPresetTemplate.svelte`: `OPEN_WAVE` 16; item-positional `opening` set (remapped on move/remove); `openWave()` self-registers opened positions in `deferred`/`colourPending`; `stageStep` runs waves, then bodies, then colour; `toggleAll` collapse branch `allOpen || opening.size > 0`, Stage 1 path for 16 or fewer closed; `toggleOpen` drops the position from `opening`; label/icon follow the same condition. No card, LongTextField, `en.ts` or storage change.
- Tests: staging suite C1-C24 adjusted, W1-W20b added (each titled reproducer or guard); `frameStager.test.ts` S-1/S-2. Spec `docs/design/studio/PRESET_TEMPLATE_SPEC.md` 4.2.

## Evidence
- Gate 2 (fresh native Sonnet adversarial-reviewer): [APPROVE], two EDITORIAL notes (W15 covered by C11; cosmetic label on stale-only `opening` during a drag, plan risk 11). Reviewer re-ran M19, M22, M26, M33 mutants: each killed.
- Coder (not evidence): new reproducers fail on origin/main code (20 failed of 58 incl. guards whose expectations changed); mutants M19-M35, M38-M40 killed.
- Orchestrator runs: 184 files / 4301 tests across Studio, source-scan set (areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry, studioTokens, frameStager) pass except one GreetingCards window test that timed out at 20 s under load and passed alone (4/4); svelte-check 0 errors.
- Stage 0 (PC, diagnostic, base add410f1f; `%TEMP%\risu-b715\1234-s2a\stage0-report.md`, not committed): `content-visibility:auto` + `contain-intrinsic-size:auto 44px` halves the 4x first-frame task (about 200 to 72 ms) but not the click task (script flush 45-120 ms), largest first task about 198 to about 101 ms, and it changes the closed-list scroll extent until cards render: staging stays. The header-open flush is 60-75% chevron icon swap (`{#if open}` ChevronDown/Right in StudioPromptItemCard); the plan's chevron lever needs a ruling and a Gate 1 addendum (PR B territory), not done.

## Device
See the S12 section appended by the session (Note 9, NORMAL build, rule R by phase, MC-7590).

## Unresolved
Bar outcome under rule R; chevron lever decision if S12 misses on body/colour-phase gaps; PC 1x/6x before/after owed (diagnostic).
