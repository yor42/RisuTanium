# #1627 stage handoff (T3 of #1619: F9 scroll-root cache)

Date 2026-12-09. Branch `claude/1627-t3`, base origin/main 8a842082e. PR closes #1627.

## Completed
- `src/ts/gui/nearViewport.svelte.ts`: `findScrollRoot` caches the resolved root per visited ancestor in a module Map, cleared on the next microtask (MC-9800). Everything else (registry, margins, fail-open) is unchanged.
- `src/ts/gui/nearViewport.scrollRoot.test.ts`: A5 (style reads equal for 2 and 200 rows, at most depth+1), same-root sharing, re-read between batches, fail-open on a throwing `getComputedStyle`.
- Mutant M4 (original `findScrollRoot` restored): A5 fails; the other three tests pass.

## Owed
- Verifying measurement: 4x chat reload profile and phone chat open (device row). Not run by this session; listed as owed to lane A.
