# #1740 / #1741 stage handoff, 2026-12-11

## State
- Branch `claude/1740` off `origin/main` 09c0e6e0f. Tier 1 (contained UI, no persisted format, read order, dirty tracking or durability), short in-session plan, one Gate 2 (fresh `adversarial-reviewer`). PR uses `Closes #1741` and `Refs #1740` (see below).
- Rulings: MC-10610, MC-10611 in `Agents/mc/1740.md`.

## What changed
- `src/lib/SideBars/SidebarRail.svelte`: `railBinding` skips its synchronous `readViewport(node)` while a `ResizeObserver` exists (its first report reads the viewport and calls `machine.rectChanged()`); without one the read stays.
- `src/lib/UI/Home/HomeShell.svelte`: the lattice arms in a `setTimeout(0)` from the second animation frame (cleared on destroy). `Oe` = the lattice `draw` (MC-10610).
- Tests: `SidebarRail.memory.svelte.test.ts` gets reproducer (R) (fails on the base) and a no-observer compatibility guard; `HomeShell.lattice.svelte.test.ts` gets a fake `setTimeout` and an arm-task step (L1 and L6 fail on the base).
- No `lastHomeMode` writer added; no en.ts key.

## Evidence
- Whole directories run: `src/lib/SideBars`, `src/lib/UI/Home`, `src/lib/Nexus/network` (146 files); then the two edited test files again. `pnpm check`: see PR body.
- Profile source: `%TEMP%\risu-1731\run\` (prf-2: `se` = `readViewport`, `Oe` = `draw`).

## Not done (why #1740 stays open)
- The first-mount split (shell and first grid row in the `loadedStore` task, rail and rest after the first frame) needs a per-component profile of the remaining ~359 ms. Candidates: `ActivityGrid` compact measures `clientWidth` in a mount effect (second forced layout; it first renders 20 weeks) and is on both Homes including Hybrid; HomeRoleplay's shelf.
- GC (21 ms) and `database.svelte` getter chains untouched.

## Device rows owed (Note 9, synthetic profile, lease, device-tester; never the Fold 7)
- D1 cold start x3 with the MEASURE build on the 485-character profile: compare the long task starting at `loadedStore-set` (was 424-433 ms) and the `Oe` samples position (was before `home-first-frame`); soft bars.
- D2 first frame: rail shows its rows with no empty flash on a wide band (tablet/landscape), remembered rail scroll restored after relaunch; V5 Hybrid remembered, no Roleplay flash.
