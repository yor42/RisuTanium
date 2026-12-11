# Per-module top-level timing in a measurement build (#1770)

`util/moduleTimingPlugin.mjs` brackets every module's top-level body with User Timing entries so a profile, trace or
`performance.getEntriesByType('measure')` yields a per-module top-level time. It exists to split the 59 ms of own top-level work in the
`database.svelte` chunk (640 bundled modules; `Agents/Findings-2026-12-11-1755-1756-parse-attribution-and-code-cache.md`, G5c).

## Build

```
set VITE_RISU_MEASURE=1   (PowerShell: $env:VITE_RISU_MEASURE='1')
pnpm build
```

The plugin loads only for `vite build` with `VITE_RISU_MEASURE=1`, the flag that turns the boot marks on (`src/ts/process/memory/measureFlag.ts`).
A normal or release build contains no `risu:mod:` string; `src/ts/moduleTiming.build.test.ts` builds both and checks it.

## Read

- Each module adds a mark `risu:mod:start:<path>` before its body and a measure `risu:mod:<path>` after it (`duration` is that module's own top-level
  time, including any top-level `await` inside it). Paths are repository-relative, or start at `node_modules/` for dependencies.
- Table, in the page console: `performance.getEntriesByType('measure').filter(m => m.name.startsWith('risu:mod:')).sort((a, b) => b.duration - a.duration).slice(0, 30).map(m => [m.name.slice(9), +m.duration.toFixed(2)])`.
- The same entries appear on the User Timing track of a DevTools or CDP trace.

## Limits

- Order and semantics are untouched: the marks sit in the module's own statement order (import hoisting, side-effect order and top-level `await` unchanged).
- A module whose only job was to be tree-shaken now has a side effect, so a measurement bundle can retain modules a normal build drops. Compare module times, not bundle size.
- A module's time excludes its imports (they ran earlier); with top-level `await` the time is wall-clock, which includes waiting.
- Measure on the phone for absolute numbers; desktop numbers are best-case (ratios transfer). A Note 9 run is owed and soft.
