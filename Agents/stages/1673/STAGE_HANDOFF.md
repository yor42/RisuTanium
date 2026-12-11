# #1673 (#1661 T5) one-time plugin data import — stage handoff (2026-12-11)

## Completed

- PR from branch `claude/1673` (`Closes #1673`), base origin/main c0c77eb21, rebased on current main before the push. Tier 2. Critical contracts: persisted writes into non-Studio owners (residency write rule 2.3), the put-back nomination, and the commit wait before `done`.
- Sizing: `gates/sizing.md`. Plan: `PLAN.md` (designer PLAN-v2 plus the Gate 1 round 2 amendments B1-B7).
- Gate 1 opus-reviewer:
  - round 1 [REJECT] (S1: `waitRounds` had no stop, ceiling or cancel exits; S2: AssetGod `__folders__` was not handled);
  - round 2 [EDITORIAL], carried as B1-B7 in PLAN.md.
  - Records: `gates/gate1-r1.md`, `gates/gate1-r2.md`.
- Decisions: `Agents/mc/1673.md` MC-10240..MC-10246, all asked of the maintainer:
  - the offer imports everything the plugin holds, thumbnails included;
  - a module that stayed loaded does not withhold `done`;
  - a `blocked` module save stops the run with its own notice;
  - no change-log rows;
  - a declined lorebook repair counts as transient "couldn't be loaded";
  - the Settings row stays visible when saving is off, and a tap shows one notice;
  - one Studio Undo step per folder, reusing `assetMove`.
- Implementation:
  - four serial Sonnet coder stages (B7: there is no Opus coder route), with Gate 2 by opus-reviewer over all four;
  - a test-warrior rebuild of the stand-in residency rows on the real rig;
  - the translator for the 7 locales;
  - one remediation round after Gate 2.
- Gate 2 opus-reviewer:
  - round 1 [REJECT]:
    - F1: Cancel during a module stub load made the run reject and lost its report;
    - F2: the Studio offer wrote with the live owner prop after its awaits;
    - F3: an await sat between `liveFullOwner` and the write;
    - E1-E5 editorial.
  - Re-check round 2 [EDITORIAL]: F1-F3 fixed, E1-E4 done, plus E-R1..E-R4.
    - E-R2 and E-R3 were applied after the re-check: two test titles, and a cancelled load now counts its own owner as not reached. A separate independent review covered that change.
  - Records: `gates/gate2-r1.md`, `gates/gate2-r2.md`, `gates/gate2-r2-er3.md`.
- After the rebase, the wider `src/lib` sweep found one regression: `StudioDetail.moduleForm.svelte.test.ts` failed 30/31. The Studio offer's lazy import of `pluginImport/offer` pulled `parser.svelte.ts` into that suite, whose `process/modules` mock has no `getModuleAssets`. Fix: `mayHaveAssetGod`, a synchronous, untracked pre-check. The offer core loads only for an owner held by exactly one loaded slot carrying an AssetGod key; `offerState` answers hidden for every other owner. Reviewed independently [ACCEPT] in `gates/offer-precheck-review.md`. Its two editorial notes (untrack the pre-check; guard a non-array character list) were applied.
- Files outside the batch plan, approved by lane A:
  - `src/ts/studio/edit/assetSetters.ts`: the `fileUnfiled` intent;
  - `src/ts/characterMeta.ts`: `clearImportMarker`, a self-contained block; the header names it as a second root writer.

## What T5 adds

- `src/ts/pluginImport/` (new):
  - `ownerAccess.ts`: live owner, quiet restore of an archived character, module acquire with a real release.
  - `commitWait.ts`: save and wait with stop, ceiling and cancel exits.
  - `cmv5.ts`: `cmv5_memos` and `cmv5_thumbs` from pluginStorage.
  - `assetGod.ts`: `extensions.assetGod.folders`, read under both spellings, with `__folders__` creating empty folders, and `thumbnail`.
  - `offer.ts`: offer state.
  - `run.ts`: the run.
    - Phases, then busy `import`.
    - An owner pass reads the mark count, takes the live owner, builds and writes in one synchronous stretch, then requests the save and waits for the commit.
    - Put-back nomination for owners it loaded.
    - `done` only after the commit is confirmed.
    - Cancel, memory, save-unconfirmed and blocked stops.
    - An unconditional final notice; an unexpected phase fault still reports, then shows the error.
  - `undo.ts`: the Undo toast.
- Residency hooks:
  - `coldCharacterAccess.ts` `restoreArchivedForWriteQuiet`;
  - `characterPutBack.ts` `nominateForPutBack`.
- UI:
  - `DataPluginImportRow.svelte` (Settings, Data page, `data.pluginImport` row);
  - `CharacterMetaImportOffer.svelte` in the memo dialog;
  - `StudioPluginImportOffer.svelte` in the Studio asset list. The owner is captured at tap and a stale check runs after the awaits.
- Copy: en.ts block of about 45 keys, plus the 7 locales.

## Test and gate results

- Tests:
  - New test files: `src/ts/pluginImport/tests/` (14 files, incl. `cancelDuringLoad`, `runPutBackReal`, `runResidency`); the offer and row component tests; `coldCharacterAccess.quiet.test.ts`; `characterPutBack.nominate.svelte.test.ts`.
  - The F1 reproducer failed on the pre-fix code: the AbortError rejected out of `runPluginImport`. The phase-fault guard also failed then: a synthetic fault rejected out.
  - After the rebase and the pre-check fix: src/lib/Studio + src/lib/Others + src/ts/pluginImport 396 files / 6930 tests passed; all of src/lib before the fix 1207 files with only StudioDetail.moduleForm failing (fixed since, 31/31); the repo-wide source-scan set 205 files / 6862 passed, 3 skipped; svelte-check 11202 files, 0 errors, 5 pre-existing warnings.
- Seen once under load before the pre-check fix, not reproduced in later runs: `StudioAssetList.urls.svelte.test.ts` 2 tests with a module-initialization ReferenceError. The pre-check keeps the offer core out of that suite's graph.
- Mutants:
  - Gate 2 r2 killed MF1-no-abort-mapping, MF2-no-stale-check and MF2-both.
  - Equivalent in tests:
    - an added await inside the write stretch (MF3; microtask-free fakes cannot see it);
    - nomination-before-wait;
    - drop-tick;
    - M7;
    - MF2-owner-prop-in-steps (the stale check already guards it).
  - Not run in place: M10.

## Leftovers and known limitations

- E-R1: on a run-level fault, the error alert replaces the final notice in the single-slot alert store. The Undo toast and its counts stay, and the lock is released.
- E-R4: the put-back nomination after a cancelled load has no test. An aborted flight is usually dropped, so it answers `not-loaded`, which counts as "unloaded" in the Modules line. This affects the report label only.
- Gate 2 E5:
  - an archived group copy carrying AssetGod data is skipped without a "group" count;
  - M-B2 (zero holders counted as unsettled) survives; it is a report label on a mid-run deletion;
  - `importThumb` can save a thumbnail asset that no slot references; GC collects it.
- A rejection inside `finish` itself (from `postUndo`) still propagates. This is not new.
- Both offers load their planners with a dynamic import, because 15 StudioAssetList suites mock globalApi without `readImage`. The catch covers only the import.
- Rows N7 and N20/G1 still run on the stand-in residency.
- Korean strings await the maintainer's review.
- Device row owed (no lease in this session): T5-D3 on Note 9 with synthetic data (MC-1666). A run over 50 archived characters and 20 module stubs with folders, recording peak JS heap, run time and the stayed-loaded count.

## Next stage

None within #1673. Remaining #1661 work follows its batch plan (T3 #1671 runs in parallel and owns GridCatalog.svelte and the characters.ts event sites).
