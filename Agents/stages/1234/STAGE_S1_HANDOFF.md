# STAGE_S1_HANDOFF #1234 Stage 1 (cheaper Expand all card bodies: implementation)

PR: from `claude/1234-s1` (Refs #1234, no closing keyword). Base origin/main 6f19075ce. Decisions: MC-7450..7453 (plan session), MC-7460..7463 (`Agents/mc/1234-s1.md`).

## What changed
- `LongTextField.svelte`: prop `colourPending` (default false), one derived `overlayDrawn` governs overlay mount, textarea colour and caret class; overlay and check schedulers are touched only when colour is ready (first sync, edits, programmatic changes, mount effect, scroll); a flip-only effect touches them on pending to ready; focus and `reveal` colour a pending field at once.
- `StudioPromptItemCard.svelte`: passes `colourPending` to its two LongTextField sites.
- `StudioPresetTemplate.svelte`: positional `colourPending` set beside `deferred`; colour phase after the last body (drops ineligible entries; low power clears the set in one step; drag pause and cancel as for bodies); `SYNC_BODIES` 4 to 1; Expand all only (toggle, add, move colour at once); Collapse all clears both sets.
- Tests: new `LongTextField.colourPending.svelte.test.ts` (F1-F9), `StudioPresetTemplate.staging.svelte.test.ts` (C1-C24 adjusted/added), helper waits in the three older template test files (MC-7463). Spec `docs/design/studio/PRESET_TEMPLATE_SPEC.md` section 4.2.
- No persisted, dirty-tracking, port, write-controller or locale change.

## Evidence
- New reproducers fail on origin/main (23 failed, 14 passed of 37 on the base; guards pass as labelled). Mutants M1-M18 plus extras all killed (coder report, `%TEMP%\risu-b715\1234s1\coder-report.md`, not committed).
- Targeted run: 14 files 367/367; source-scan set (areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry, probe, readFileSync scanners of Studio files) 10 files 481/481; svelte-check 0 errors.
- Gate 1 six amendments: all met (coder report checklist). Gate 2: see PR.

## Owed after merge (not run by this session)
1. Note 9 acceptance row (plan S12): 112-item R12-P1 template, Expand all, 3 runs, largest rAF gap at most 120 ms and no second gap over 100 ms; record time to last body and to last colour, the Collapse all gap (record only, MC-7122), build flavour named (NORMAL if feasible, else MEASUREMENT; if a normal build costs nothing extra run it once and state both).
2. The 411 px Expand all label row, still owed from #1285, plus the NORMAL-build recheck.
3. PC 1x before/after (busy per body about 10 ms or less, forced layouts per body 2 or fewer) and PC 6x before/after, diagnostic only (MC-7453); Stage 0 (X and the 130-148 ms gap attribution).
4. If the Note 9 row misses: lever 1 synchronous `runOverlay()` in the colour tick, then Stage 2 (d) body split, then (b) field-sizing; a revised bar (plan options A/B/C) is a maintainer question.

## Known limitations
Theme packs that restyle the textarea colour show plain text while a field waits (MC-7461); low power turned on mid-staging bunches up to about 112 check runs 250 ms later (MC-7462); hidden page keeps fields plain until visible or focused.
