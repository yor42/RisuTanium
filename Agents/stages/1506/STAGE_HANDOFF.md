# #1506 stage handoff: stage A done, stage 2 (view-only switch mark) next

Date 2026-12-08. Decisions MC-9260 and MC-9261 in [mc/1506.md](../../mc/1506.md).

## Stage A (this PR, `Refs #1506`)

- **Change.** `getModuleAssets` (`src/ts/process/modules.ts`) returns the same array while the ordered included module asset lists are the same `AssetList` objects with the same lengths; any plain (proxied) list switches the memo off. The parser asset-path cache (`src/ts/parser/parser.svelte.ts`) keeps its module layer while it gets the same array with the same length, rebuilds only the character and emotion layers on a reset, and looks names up character layer first, then module layer. All layers and the memo key are assigned together after the builds, so a throwing reset changes none of them. The selection effect and the GUI-reload hook are unchanged.
- **Why.** Each chat switch rebuilt the whole module asset index twice (selection effect plus the pointer hook): 2N module asset reads per switch in the reproducer, about 15 MB of allocation per switch on Heavy Bench (bottleneck hunt F4).
- **Tests.** New `src/ts/parser/tests/parserAssetCacheSwitch.svelte.test.ts` (E1-E12), `src/ts/process/tests/moduleAssetsMemo.test.ts` (U1-U6), a new block in `parserAssetCacheReload.svelte.test.ts` (R1-R4). Reproducers E1, E2, E3, R1, U1 fail at an assertion on base `ded87dc4f`; all 31 rows pass after. 13 planned mutants killed (Gate 2 ran 14). svelte-check 0 errors.
- **Gates.** Gate 1: `opus-reviewer` [REJECT] (E11 fixture could not kill the equal-ext blend mutant), fixed, Sonnet re-check [APPROVE]. Gate 2: `opus-reviewer` [APPROVE], no findings.
- **Known limitations.** (1) A bound persona's embedded module is never an `AssetList`, so the memo stays off while it is included: correct, as slow as before. (2) The `AssetList` whole-list-replacement rule is now load-bearing: an in-place, length-preserving edit of an installed list would stay stale until the list set or a length changes; no such writer exists today. (3) The memos hold one slot, so a send for another subject costs a rebuild, as before.
- **Owed.** PC re-profile (pcB B2 switch allocation sampling) and the Note 9 switch row; lane A runs them. Mocked counters do not prove device memory.

## Stage 2 (next PR, `Closes #1506`)

- **Goal (MC-9261).** A switch that changed only view fields of a character's shard entry (`chatPage`, `lastInteraction`) rewrites that entry from the saved one, without walking and encoding the whole character (about 27 MB per switch: `normalizeCharacter`, `characterSteps`, `plainValue`).
- **Premises from sizing (source-read, `%TEMP%\risu-b715\1506\sizing.md`).** No dirty generation exists. The selection change itself marks the newly selected character: `dbChangeEffects.svelte.ts` 6b-front and 6b-char call `markChanged(true)` on re-run. The marked pass (`saveLoop.shapeOf` to `saveEncoder.scopeOf` to `planScopedEncode`/`encodeScopedParts`) normalizes the whole character before digest reuse. `carriedEntry`/`overlayStub` in `codec/scoped.ts` already carry a previous entry and patch some moved fields, but deliberately not `chatPage`/`firstMsgIndex`. Reading raw proxy targets is refuted (MC-9260).
- **Contract to challenge.** A view-only mark narrows what a mark means ("partition, never narrow", MC-1320, MC-1337). Stage 2 must say what proves nothing else in the character changed, including writes the hook cannot see and edits made while the character was unselected. Saved bytes must equal the full path's (MC-175, MC-350).
- **Process.** Tier 2: sizing refresh, designer plan, senior-advisor challenge before implementation, `opus-reviewer` at Gate 1 and Gate 2 (critical contract: dirty-tracking dependencies and the store2 shard-entry write). Do not touch #1545's files (Tauri store, `commit.ts` put path, `putMeasure.ts`, native writer).
- **Start.** Only after the maintainer is asked (MC-3621, MC-3622), from latest `origin/main` once stage A merges.
