# #2193 SR-1 Gate 1 dispositions (orchestrator, 2026-12-18)

Plan: [sr1-plan.md](sr1-plan.md) (designer, base origin/main bc637622b). Sizing: [sr1-sizing.md](sr1-sizing.md). Gate 1 round 1 (opus-reviewer): [sr1-g1-r1.md](sr1-g1-r1.md), **[EDITORIAL]**, no substantive finding. Gate 1 is closed by this file; the implementation brief applies the plan as amended below.

Ruling applied before review: MC-13253 (floor 4, range 4..250, default 25) resolves the plan's Q1. Every floor "3" in the plan reads as 4.

- **E1 ADOPTED.** Floor-4 numbers: at L=4, delegating in round 1 gives child round 2, wind-down 3, parent reserved round 4 (AS-S3, A-T3..A-T5). The zero-child-round path stays covered at L=4 by delegating in round 2 (wind-down 3, parent 4; L-A5 below). Reader S-T1: 0, 2, 3, −5 → 4; 4 kept. Setter S-T2 and UI S-T16 refuse 3 as well as 2 and 251. New mutant MS6b "setter accepts 3" → S-T2, S-T16. The plan's L=3 test values read as L=4.
- **E2 ADOPTED.** `roundLimitOf` fails closed: `Number.isSafeInteger(m) && m >= 1 ? Math.min(m, TOOL_ROUNDS_MAX) : TOOL_LOOP_MAX_ROUNDS`, with the ceiling constant in `toolLoop.ts` (`toolRounds.ts` imports it). New mutant MS27 "no guard in `roundLimitOf`" → S-T4 with `maxRounds` NaN and Infinity capping at 25.
- **E3 ADOPTED.** The source guard scans exactly `subRun.ts`, `delegateclient.ts`, `delegateSink.ts` for a literal 25 and for `TOOL_LOOP_MAX_ROUNDS`/`newToolLoop`; `toolAuthorize.ts` gets the identifier-only check. New mutant MS26 "child request omits `toolLoop`" → A-T3 at L=40, A-T8.
- **E4 ADOPTED IN PART.** The reader maps any finite number to `clamp(trunc(v))` (so 1e20 → 250, 40.5 → 40, −3 → 4); non-numbers, NaN and ±Infinity → 25. S-T1, S-T13 updated; MS4 becomes "reader coerces the string '40'". Copy nits go to the ui-copy pass.
- **E5 ADOPTED.** S-T12's file-side fixtures carrying `utilityToolRounds` come from the legacy encoder over a crafted tree, as the skill-library import harness does; "real exporter output" is reserved for upstream-shaped and fork-exported files.

Known limitation added: **L-A5** a delegation late in the turn (parent round r with L − r − 2 ≤ 0) gives the child only the wind-down round; it answers without tools.
