# #1740 stage handoff, 2026-12-12 (final stage)

## State
- Branch `claude/1740` off `origin/main` 4a832c993. Tier 1 (contained UI; no persisted format, read order, dirty tracking or durability). PR uses `Closes #1740`.
- Scope: MC-11320 (in `Agents/mc/1804.md`, PR #1945): the #1804 profile showed the ~418 ms Home first-mount task holds no character grid, so the planned split became three targeted fixes with no visible change. Earlier stage (PR #1796, MC-10610, MC-10611): rail viewport read skipped with a ResizeObserver, lattice arming deferred.

## What changed
- `src/lib/SideBars/SidebarRail.svelte`: the rows effect compares against the previous `charImages` (and `IconRounded`) untracked, so it no longer re-runs on its own write (measured ~40 ms of deep compare through proxies plus a rebuilt list).
- `src/lib/UI/Usage/ActivityGrid.svelte`: the compact grid reads its width in a `ResizeObserver` callback instead of a synchronous `clientWidth` read at mount (measured 52 ms forced layout); without `ResizeObserver` the mount read and window resize listener stay.
- `src/ts/gui/tooltip.ts`: `tooltipRail` builds its tippy instance on the first hover or focus and replays that event; one throwaway instance on a detached element at the first call binds tippy's global touch listener up front, so `touch: false` still holds on the first tap (Gate 2 round 1 finding F1).
- Tests: reproducers R1 (rows built once per mount), R2 (no synchronous `clientWidth` read with an observer), R3 (no tippy instance before interaction), R-F1 (a touchstart before the first hover keeps the tooltip closed); existing K11, pointer `touch:false`, window tooltip bound and `HomeShell.studioReturn` S4b-F4 adjusted to the lazy tooltip and the extra observer with their meaning kept.

## Evidence
- Reproducers red on the base or mutant and green after: implementer reports `%TEMP%\risu-1740\impl\result.md`, `%TEMP%\risu-1740\fix1\result.md`; R-F1 independently re-run by the round 2 reviewer.
- `node vitest.mjs run src/ts/gui src/lib/SideBars src/lib/UI/Usage src/lib/UI/Home`: 187 files, 2795 tests passed. `pnpm check`: 0 errors.
- Gate 2: round 1 [REJECT] (F1, touch on first tap), round 2 [PASS] (`%TEMP%\risu-1740\gate2\result.md`, `%TEMP%\risu-1740\gate2r2\result.md`).

## Not done
- No device re-measure of the task after these fixes (soft bar, MC-7895). Method if wanted: the #1804 findings (MEASURE build, Note 9 phone 2, `cold1731.ps1`/`attach282.mjs`, source maps). Expected task roughly 310-370 ms (INFERENCE).
- Gate 2 editorial: R-F1 proves the up-front binding only as the first test of its file (tippy's module state is per file); the test comment states the ordering.
