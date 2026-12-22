# Stage handoff: Iris v2 E2a (#2640), built-in Iris assistant, bundled preset and seeding

Date: 2026-12-22. Branch `claude/e2a`, base origin/main 7699308c3, then merged with origin/main 498b3ed58 (clean auto-merge). PR: the PR that closes #2640.

## What this stage delivered
- `builtinIris.ts` (new leaf): `BUILTIN_IRIS_ID`, `BUILTIN_IRIS_PRESET_ID`, `BUILTIN_IRIS_PERSONA` (the shipped 'iris' voice text) and `isBuiltinIris`. The id is the only authority; there is no `builtin` record key.
- Seeding (`builtinIrisReconcile.ts`, `assistantStore.ts:seedBuiltinIris`, `presetActions.ts:addSeededPreset`):
  - the Iris toggle (`acc.irisEnabled` row `setValue`, both placements) seeds with Read app data on (MC-14710);
  - boot (`bootstrap.ts:loadData`, after the module-preset boot apply, with `markBootWrite`) seeds an Iris-on profile that lacks the record, with reads off, and queues the one-time notice (MC-14715);
  - admission (container, limit, any entry carrying the id, readable or not) runs before the preset push; the preset is pushed only when no `taskPresets` entry, readable or not, carries its id, and is repaired only while the built-in still points at it;
  - a failed seed keeps Iris on, toasts and retries on the next toggle or boot; nothing seeds unless `irisEnabled === true`, during a restore, on a read-only page, or when `utilityAvailable()` is false.
- Toggle off turns the built-in's reads off (MC-15059). A `.bin` import (and an old numbered-backup load, which shares the step) turns them off inside `importTree.ts:applyImportOverlay`, as part of the import commit (MC-15242; `builtinIrisImport.ts`).
- Persona: `hybridPersona.ts:sendPersonaOf` sends `BUILTIN_IRIS_PERSONA` for the built-in with no non-blank string persona, ahead of any preset (MC-15241, MC-15053). Reset clears the own persona. A duplicate with no own persona stores the shipped text (MC-15240). Delete is refused before the confirm.
- `.bin` export: no filter; the warning names the built-in and its preset like any assistant and preset (pinned by a test).
- Leaves for node safety: `assistantRead.ts` (DBState-free `readAssistants`, re-exported by `assistantModel.ts`), `iris/irisModel.ts`, `utility/utilityAvailable.ts`.
- UI: `ManagerAssistantDetail.svelte` shows a Built-in mark, the built-in persona help, the Reset control and refuses delete. No new data-part; `src/styles.css` untouched.
- Locales: 8 new keys and 2 reworded (`settingsShellInputIrisHint`, `help.irisPrivacy`) in all 8 files.

## Interfaces for later stages
- E2b, E7, E8 and E9 may call `isBuiltinIris(id)` and read `BUILTIN_IRIS_ID`. E9 ends conversation grants in `setAssistantReadsAppData`, which the toggle off already calls for the built-in.
- E7's import pass goes in the success branch of `reconcileBuiltinIris` (design section 6, advisor 10); out of scope here (plan, Requirements and scope).
- No new root key, persisted member or migration.

## Tests
- Plan and required tests: `Agents/stages/2640/PLAN.md` (rev 3). Gate records: `Agents/stages/2640/gate/`.
- Red-before-green on 7699308c3 and the mutant table: coder reports (session temp `e2a/IMPL.md`, `FIX_G2r1.md`). Every plan mutant, AM-1's included, fails a repository test; Gate 2 r2 re-ran the S1 and E1 mutants.
- On the merged tree: `node node_modules/vitest/vitest.mjs run` over the assistants, utility tests, Manager, manager, iris, lang, bootstrap, import/export and rtb files: 169 files, 3488 tests, exit 0. `pnpm check`: 0 errors, 9 warnings, exit 0.

## Gates
- Gate 1: r1 opus-reviewer [REJECT] (S1 node-env import graph); r2 [EDITORIAL] (R2-E1 carried as AM-1; advisory AM-2 adopted).
- Gate 2: r1 opus-reviewer [REJECT] (S1 test gap on an absent `irisEnabled`; E1-E3 editorial); r2 [APPROVE].

## Decisions
- MC-15240, MC-15241, MC-15242 (`Agents/mc/e2a.md`, product rulings).

## Leftovers
- E3 (Gate 2 r1): the coder hand-back rows 11, 13, 14 and AM-2 were stale; corrected in the PR text. The `.bin`-import rule's placement inside the carry block (AM-2) is real but only guarded, not pinned: the encoder drops `undefined`, so an outside placement writes the same bytes.
- Advisory, not taken (Gate 2 r1): the repaired preset's model (M6) and a read-only-page row with Iris on (T8b).
- Bookkeeping: the first designer dispatch (e2a-des-1) is recorded as failed in the workflow state because `finish` ran without `--status completed`; the plan was delivered.

## Next stage
E2b (#2642) per `Agents/stages/2374/DESIGN.md` section 8, in its own session after the maintainer is asked.
