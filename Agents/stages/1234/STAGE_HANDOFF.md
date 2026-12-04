# STAGE_HANDOFF #1234 (Expand all stall, Studio prompt template form)

PR: see the PR for `claude/1234-expand`. Base origin/main (rebased before push). Tier 2; Gate 1 two rounds (r1 [REJECT] 3 substantive on the deferred-set rules, r2 [REJECT] one mutant-table defect, no design fault; second round dispositioned by addendum, no third design round), Gate 2 [EDITORIAL] (slow tests: timeouts raised).

## Decisions
MC-7120 (Note 9 gap <=120 ms, PC 6x <=50 ms), MC-7121 (hidden empty body, no placeholder), MC-7122 (Collapse all out of scope), MC-7123 (label nowrap). Recorded in `Agents/mc/1234.md`.

## What changed
Expand all opens every card at once but mounts only the first 4 newly opened bodies in its own task; the rest are "deferred" (positional set, never re-mapped, so no mounted body is ever unmounted) and a frame stager (`src/ts/studio/frameStager.ts`, 6 ms budget per frame, at least one body per frame, paused during a drag, cancelled on Collapse all and unmount) mounts them in list order. A toggle, a move's destination and an added item mount at once. Files: `StudioPresetTemplate.svelte`, `StudioPromptItemCard.svelte` (prop `deferBody`), `frameStager.ts` + test, `StudioPresetTemplate.staging.svelte.test.ts` (C1-C14), `firstFrame.test-helpers.ts` (`queuedFrameCount`), spec 4.2. The V1 trigger editor has no Expand all (windowed list): no change.

## Tests
staging + frameStager + five StudioPresetTemplate suites: 94/94; localeParity, provider, fieldRegistry, areaParts: 410/410; the other firstFrame-helper importers (244 files in Gate 2): pass. svelte-check: 0 errors. C1/C2 red on origin/main ("expected 40 to be <= 4"), green after. Mutants killed per Gate 2 (no-union, no undefer of move destination, no drag pause, no cancel on destroy) plus coder's table; MU12 equivalent.

## NOT done (owed)
- Stage 0/4 PC before/after trace: NOT RUN. No browser-automation dependency is installed and the existing CDP harness (Agents/Tools/chatshell-cdp) needs a prod build and a prepared Studio profile; the jsdom tests prove ordering and the first-task bound, not frame time. Constants (SYNC_BODIES 4, 6 ms) are starting values from the issue's 1487 ms / 112 cards (about 13 ms per card): INFERENCE.
- Note 9 row owed (one number, before = 1487.2 ms from Findings-2026-12-02-phone-707c-rows.md R6): Expand all on a 112-item template (R12-P1 recipe), largest rAF gap and time to last body; must be <=120 ms with no second gap >100 ms (MC-7120); also Collapse all gap (record only) and the "Expand all" label at 411 px (no wrap). If missed, tune SYNC_BODIES 2..8 / budget 4..10 ms; outside that is plan-level.
- Known limits: while the page is hidden/throttled, deferred bodies stay hidden until visible (rAF); Tab order loses a deferred body's fields until it mounts.
