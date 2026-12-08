# #1578 stage handoff: implementation (S0-S3)

Date 2026-12-08. Base origin/main b95d73014. Branch `claude/1578-build`, one PR "Closes #1578". Design stage (PLAN.md, Gate 1, MC-9680..9688) is merged; this file replaces the design handoff.

## Completed
- S0 `homeModeHeldToast(mode)` in en.ts and the 7 locales (colon form; Korean for maintainer review, MC-9692).
- S1 `src/lib/UI/Home/homeSwitcherPill.ts` plus tests (nearestIndex, clampCentre, dragStarted, nextFocusIndex, CSS parsers, touch gesture reducer, activationOf).
- S2 `HomeModeSwitcher.svelte` rewritten as a radiogroup of radio buttons with a thumb; runtime tokens in `src/styles/home-tokens.css`; `HOME_PART_NAMES` and `SHARED_TOKEN_CONSUMERS` census; `darkBase.ts` docs-only list (MC-9691); HomeTopBar focus memory re-keyed to `[data-part="home-mode-option"]`; tests rewritten/re-keyed (HomeModeSwitcher, HomeShell, HomeShell.layout, HomeTopBar.tasks, homeTokens H-1).
- S3 touch drag (no pointer capture, pointerId-filtered, one-shot trailing-click swallow, stale-session reset by time, MC-9690) plus `HomeModeSwitcher.drag.svelte.test.ts` (26 tests, 17 mutants killed in a hash-verified scratch run).
- Gate 2 (fresh Sonnet adversarial-reviewer, report `%TEMP%\d1578\gate2-report.md`): [EDITORIAL], no substantive defect; the five Gate 1 amendments met. Editorial notes: full-width colon for cn/zh-Hant (fixed), same-pointer-id stale reuse, tab stop when the focused option vanishes (no trigger found).

## Test results
Home, themePack, styles/tests, src/lang: 177 files, 7850 passed; studio fieldRegistry probe/test, StudioPresetAdvancedForm.provider, focusRingSweep, a11yNames, motionPrefs, schemeClasses: 454 passed. svelte-check: see PR body.

## Not done / owed
- S4 PC rows (CDP at 320..1480 widths, locales) not run in this session.
- S5 Note 9 rows D-1..D-9 owed to the device stage (D-1 re-runs the #287 TalkBack N3 check and decides the button-group fallback from the two named observations; D-4 decides the capture-on-pressed-option fallback).
- Accepted limitation: TalkBack may not deliver a click to a held aria-disabled option; it still gets the "Coming later" description (MC-9683).
