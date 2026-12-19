# #2314 R-1a stage handoff: reminder records, display and page delivery (implemented)

Branch `claude/r1a`, base origin/main `f220055ca` (merged forward to `9d4c24f81`). PR `Closes #2314` only (not #2192, not #2150). Authority: `Agents/stages/2192/PLAN.md` rev 5 + `PLAN-DELTA.md` + `PLAN-ERRATA.md`; MC-13290..13299, MC-13530..13532 (`Agents/mc/r1a.md`).

## Completed
- Gate 1: `g1-delta.md` [REJECT] (C1, C2), PLAN-DELTA, `g1-r2.md` [REJECT] (S1), PLAN-ERRATA (patch-shaped step); no third round (MC-13531).
- Implementation in four Sonnet coder stages (A pure records and the shared step, B Node arm store/stamp/canNotify/composed restore clear, C commands and page timer, D Settings page/editor/menu entry/en keys), translator for 7 locales (twice). Gate 2: `g2-r1.md` [REJECT] (test rows S1), remediation, `g2-r2.md` [APPROVE].
- PC-4 run: `pc4-leg1.md`; FAILED (permission denied, no prompt), Windows stays Listed only (MC-13530).

## Architecture
- One additive export `updateScheduleState` (patch-shaped, in the chain and seal) in `scheduleState.ts`; format unchanged (R-1a1's "neither changes the state file" is corrected: the module gained one export). B-1a reuses it for claim/settle/day/caps; its `release()` conversion belongs inside the clear's `release`.
- `remind` is one table entry in `scheduleActions.ts`; the rule, arm-hash wrapper (no model), ledger (`matchedEntry` by slot and rev), due/derived state, Node arm store (`risutanium.remind.v1`, store lock, baseline stamp), `canNotify()` (`WINDOWS_PC4_PASSED=false`), timer/deliver, commands, Settings > Reminders (legacy index 21), Remind me entry, bootstrap start.
- Node clear runs inside `disarmSchedulesForRestore` after a lazy import and the state clear; static imports stay type-only.

## Tests
`pnpm check` equivalent (svelte-check, 8 GB heap): 0 errors, 9 pre-existing warnings. Targeted vitest on the merged tree: schedules, settingsShell, lang, Setting, Utility, store2, drive, bootstrap: all pass incl. localeParity. Mutants: stages A/B/C/D and Gate 2 round 2 (G10, G11): all killed (reports in %TEMP% scratch, listed in each stage report).

## Leftovers
- PC-4 follow-up (Windows desktop): native toast or wry permission (MC-13205 N3).
- L-R13, E4, E6, E9, E10 known limitations (MC-13532). E3/E8/R6 inherited from R-1a1.
- R-1b (tool, card, outcome note), R-2 (Android alarm, settings link, bridge for `canNotify()`), R-3 (boot) follow.
- `.claude/worktrees/r1a-pc4` (disposable detached build worktree, flipped constant uncommitted) and `%TEMP%\r1a-pc4\target` (release build) can be removed by lane A (destructive cleanup is asked).
