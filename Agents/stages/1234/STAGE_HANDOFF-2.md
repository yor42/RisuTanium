# STAGE_HANDOFF-2 #1234 (cheaper card bodies for Expand all: plan stage)

PR: the docs-only PR from `claude/1234-plan` (Refs #1234, no closing keyword). Base origin/main 9458284e1 (contains #1285 and #1300). No application code changed.

## What this stage did
- Measured what one card body's mount costs (PC 1x CDP trace and stub experiments on a scratch build of 9458284e1, plus the existing Note 9 CPU profiles from phone batch C). Summary in `PLAN-2.md` Appendix A. One plain body is about 15 ms busy at PC 1x (i9, best case): `LongTextOverlay` about 35%, `fit()` 10-25%, the rest of the form (selects, input, icons, paint) about 55%. The forced reads (`applyBox` offsetWidth, `findScrollRoot`) move cost and do not add it: removing them alone gains nothing.
- Designer plan (Sonnet), independent grilling (MC-778), four maintainer answers, final plan, independent Gate 1 round 1: **[APPROVE]** with 6 non-blocking amendments (`PLAN-2.md`, "Gate 1 record and binding amendments").

## Decisions
MC-7450 (Expand all bodies plain first, colour and problem rows in a later pass, Expand all only), MC-7451 (focus or reveal colours a pending field at once; low power and hidden page unchanged; no AT difference), MC-7452 (1 body in the click task; longer finish accepted), MC-7453 (PC 6x clause of MC-7120 becomes diagnostic; the Note 9 row is the acceptance). Recorded in `Agents/mc/1234-plan.md`.

## Next stage (Stage 1, one ticket session, one PR, `claude/1234-*`, Refs or Closes #1234 per lane A)
1. Read `PLAN-2.md` in full; it is Gate 1-approved. Paste the six amendments as a numbered checklist into the implementation brief.
2. Stage 0 (non-gating, PC): measure X (the 112-card open flush without bodies) and attribute the 130-148 ms second gaps by CDP trace, on a scratch build (method in Appendix A).
3. Implement through a native `sonnet-coder` in the session's worktree: `LongTextField.svelte` (prop `colourPending`, `colourReady`/`overlayDrawn`, all scheduler touch sites gated, flip-only effect, focus and `reveal` force), `StudioPromptItemCard.svelte` (two sites), `StudioPresetTemplate.svelte` (positional `colourPending` set, colour phase after bodies, `SYNC_BODIES` 1, clear points), spec section 4.2. Tests C1-C24 and F1-F6, mutants M1-M18 as in the plan. Fresh independent Gate 2 (Sonnet; no critical contract).
4. PC 1x before/after (busy per body target about 10 ms or less, forced layouts per body 2 or fewer) and PC 6x before/after (diagnostic only, MC-7453).
5. Note 9 acceptance row (plan S12): 112-item R12-P1 template, 3 runs, largest rAF gap at most 120 ms and no second gap over 100 ms; record time to last body and to last colour, the Collapse all gap (record only, MC-7122) and the 411 px label (owed from #1285). Name the build flavour (NORMAL if feasible, else MEASUREMENT).
6. If it misses: lever 1 synchronous `runOverlay()` in the colour tick, then Stage 2 (d) body split, then (b) field-sizing; a revised bar (plan options A/B/C) is a maintainer question, asked with AskUserQuestion.

## Unresolved / owed
- Note 9 margins are INFERENCE (second gap estimated 60-100 ms against a 100 ms bar).
- From #1285 and still owed: NORMAL-build recheck, the 411 px label row on the device.
- Known limitations carried: theme packs that restyle the textarea colour show plain text while a field waits; low power turned on mid-staging bunches the check runs (amendment 4); hidden page keeps fields plain until visible.
