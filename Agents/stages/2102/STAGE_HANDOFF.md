# Stage handoff: #2102 (AssetGod rerun gap at the import done marker)

#2102 is a follow-up from #1682 stage 4 (PR #2101, `Agents/stages/1682/STAGE_HANDOFF_S4.md`). It ships in one PR from branch `claude/assetgodrerun`, base origin/main 19c00285a (#2101 merged). The PR says `Closes #2102`.

## Completed

- Trace (investigator): the gap is real for folder documents. The thumbnails and plugin-manager aliases share the config root with `done` and have no gap.
- Plan (designer), Gate 1 round 1 [EDITORIAL] (opus-reviewer, E1-E6 carried as the checklist), implementation (sonnet-coder), Gate 2 round 1 [EDITORIAL] (opus-reviewer). Gate 2 findings: two untested lines (the helper's Cancel branch, the stop check before the module-manager `done`), now covered by two new-behaviour guards, and one test-helper comment, corrected. Both fixes are by the orchestrator.
- No maintainer ruling was needed, so there are no MC entries.

## Contract and failure scenario

Changed contract: the persisted import marker `risutaniumCharMeta.imports.<source>.done` (for `assetGod` and `moduleManager`) and its commit order against the character and module units.

Failure on the base:
1. A run writes a folder document to a character or module whose save is refused: the character cannot be encoded, or an edited module stub holds the module set whole. The run stops.
2. A rerun plans zero ops, because the document it would write is already in memory. It records nothing, then sets and confirms `done`, because the config root commits apart from the owner units.
3. After a reload the folders are gone and `done` hides the import offer.

The Settings > Data row can still rerun the import. Gate 2 executed this end state on the base: `done` stored, and the module unit stored without the document.

## Architectural decisions

- The fix is in shared scan code (`run.ts`), so it covers the AssetGod folders and the module-manager folders on existing modules, which share the cause (MC-091).
- `scanOwner` collects a "held" owner: a live slot whose plan has no ops but whose folders are already filed. Cold characters and module stubs are read from the stored copy and are not collected.
- `withholdUnconfirmed` runs before `markDone`. It runs only when `done` is unset, no stop or transient skip exists, and some owner is held. It awaits one fresh commit and judges each held owner with `judgeCommit`, the verdict `ownerPass` applies to the run's own writes.
  - An owner the commit does not confirm gets the existing transient `not-saved` skip, so `done` is withheld. This follows the existing hidden-row guard.
  - A wait that cannot be judged (saving stopped, timeout) names every held owner and does not stop the run.
  - Cancel is the run's stop.
- No new stop kind, skip label, UI copy or locale change, and no stored-format change.

## Changed files

- `src/ts/pluginImport/run.ts`
- tests: `src/ts/pluginImport/tests/run.svelte.test.ts`, `moduleManagerImport.svelte.test.ts`, `moduleManagerFixture.ts` (a `noHidden` option)

## Test results

- Red on base (implementer, and executed again by the Gate 2 reviewer):
  - T1 (blocked module), T2 (unencodable character) and T5 (module-manager folder on a blocked module) fail on the intended defect: `done` is set while the stored unit lacks the document.
  - T6, a new-behaviour guard (saving stops during the fresh wait), also fails on the base.
- Compatibility guards pass before and after: T3 (blocker removed, then rerun reaches `done`) and T7 (a rerun after `done` makes 0 save requests).
- New-behaviour guards for Cancel during the fresh wait: one each in `run.svelte.test.ts` and `moduleManagerImport.svelte.test.ts`.
- Mutants, killed:
  - helper removed (each phase)
  - existence-only module check
  - non-covered wait treated as covered
  - fresh wait dropped (killed by the save-request counter)
  - `done`-unset precondition dropped
  - Cancel branch without stop (M13)
  - module-manager stop check dropped (M8)

  M13 and M8 were re-run by the orchestrator after the guards were added.
- Mutants that survive with no defect: held collected for stored copies too (only more conservative), and the transient precondition dropped (an extra wait only).
- Targeted runs: `src/ts/pluginImport` all green, and `pnpm check` 0 errors (orchestrator runs, see the PR).
- Not run: an APK or desktop build, and device rows.

## Known limitations

- While another module blocks saving (an edited stub holds the set whole), or a held character stays unencodable, the rerun withholds `done` and names that owner "not saved" even when its folders are already stored. This is fail-safe and matches the run's own write verdict.
- Out of scope (Gate 1, plan open item): a source that gains new data after `done`. The phase writes again, and a stop in that run leaves `done` set with work in memory, because `done` already exists. The Settings row still reruns.
- An in-memory folder document changed without a save mark would pass. No app writer does this.

## Incident

Before its write grant was registered, the implementer appended the first test block to `run.svelte.test.ts` with a shell write. That bypassed the direct-tool guard. The block was ratified by the orchestrator, read in full at Gate 2, and its line endings match the file.

## Unresolved and next steps

- Lane A may file the "new data after done" item above as a follow-up, or record it as a known limitation.
- Device rows: none specific to this fix. The Settings import row and the plugin offer are unchanged.
