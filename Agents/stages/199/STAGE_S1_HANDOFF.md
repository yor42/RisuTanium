# #199 stage 1 handoff: update an installed card from a file (core, no UI)

Branch claude/199-s1, one PR, "Refs #199" (#199 stays open for Stage 2). Plan: `Agents/stages/199/PLAN.md` rev 5.2, Stage 1 only. Decisions: `Agents/mc/199-plan.md` (MC-7350..7355), `Agents/mc/199-s1.md` (MC-7410..7412, orchestrator applications).

## What Stage 1 delivers
- `src/ts/characterCards.ts`: `returnCharacter` honoured on every card route (JSON spec and old, YAML, PNG spec and tavern, charx, byaf): returns `{kind:'imported', index:null, character, carriage}` and pushes no slot. New exported `cardCarriage(card, module)` and `OLD_CARD_CARRIAGE`; the carriage is read before the charx module merge.
- `src/ts/importBatch.ts`: type only, `carriage?: CardCarriage` on the imported outcome (`import type`, no runtime cycle).
- `src/ts/cardUpdate.ts` (new): `CARD_UPDATE_SECTIONS`, `sameStored`, `installedShape` (real `characterFormatUpdate` from characters.ts on a detached copy), `shapeIncoming`, `offeredSections` (unavailable reasons `'format'`, `'noRisuSettings'`), `projectUpdate`, `summarizeUpdate(target, incomingShape, carriage, clone)`, `resolveLiveTarget`, `applyCardUpdate`, `restorePrevious`. Refusals are codes; no en.ts keys. characters.ts is unchanged.

## Design choices inside the plan (Gate 2 F4: none breaks a plan rule)
- Clamp only when the `alternateGreetings` entry is effective (MC-7410).
- `v3Assets = format v3 && !!data.assets` (MC-7411). **Stage 2 must show "will remove N"** for a v3 card with `assets: []` or only the main icon (emotion and additional assets emptied) and cover it in the sheet test.
- Version display: `'undefined'` maps to `''` (no version); `null` when the field is not carried.
- Result narrowing uses `'reason' in x` (svelte-check runs with `strict: false`, so `!x.ok` does not narrow); behaviour equals `!x.ok`.
- `cardUpdate.bin.test.ts` adds `utf8Write` to the browser Buffer prototype for msgpackr only when absent and removes it in `afterAll` (test-only).

## Tests and evidence
- New: `cardUpdate.test.ts`, `cardUpdate.lifecycle.test.ts`, `cardUpdate.svelte.test.ts` (`$state` DBState), `characterCards.returnCharacter.test.ts`, `cardUpdate.bin.test.ts`, `storage/tests/store2/cardUpdate.roundTrip.test.ts`: 101 tests pass. All plan S1 rows written (T1-T16, T27-T32 with sub-rows) plus Gate 2 rows G5 (clamp at index == new length), G6 (non-object parent restored), G7 (`null` restored as `null`).
- Pre-change reader: 12 of 16 reader rows fail on the intended defect (slot pushed, no character or carriage); the 4 passes are the intended guards (refused file, failing save, low-level decline, counter). T3 also reproduces the missing carriage.
- Mutants (scratch checkout): 56 of 58 plan runs killed; M62 equivalent per plan; M52 ruled equivalent by Gate 2 (the normaliser never touches `extentions`); its sharper forms (whole raw `extentions`, no `risutanium_*` exclusion) are killed by T14b/T14b2/T5. Plan wording for M52 should read "changed/noChange compare the raw incoming `extentions` wholesale, or without the risutanium_*/pngExif exclusion" (Gate 2 F6). Gate 2 remediation mutants G9 (partial write before a refusal), G5, G6, G7 killed.
- Pre-push: 173 repo source-scan test files (5946 passed, 3 skipped); svelte-check 0 errors, 5 pre-existing warnings.

## Gates
- Gate 2 (opus-reviewer, contracts dirty-dependencies, persisted-read-write-gc, asset-lifecycle): [REJECT] on one test-only finding F1 (refusal rows did not assert nothing written); source accepted on all three contracts. Remediated test-only; remediation review by a fresh independent adversarial-reviewer: [ACCEPT] (F1 closed, G5-G7 rows correct, nothing weakened, no critical contract touched, so no Opus re-check). G9's kill was executed by the remediating coder; the reviewer confirmed it by close reading. Gate 2 F2/F3/F5 were fixed in this PR; F4 and F6 are recorded above.

## Known limitations (carried into the PR body)
Snapshot purged by upstream after 3 days; orphan incoming assets after a Stage 2 Cancel are swept by a later page load; Stage 2's failure headline says "import"; stale clamp index (G1-ADV-3 E2); newGenData/screen-mode mismatch (PLAN.md Risks E3 a-c); the no-false-change fixed point holds for characters installed by this build's builder (E4).

## Next stage (Stage 2, new session after the maintainer is asked, MC-3621/3622)
Hold-menu entry in GridCatalog, `cardUpdateFlow.ts` (one-item `runImportBatch`, `returnCharacter:true`, `declined` outcome), `CardUpdateSheet.svelte` (plain text, summary computed once outside reactive tracking), Restore toast via `postUndoToast`, en.ts + 7 locales (translator), S2 tests T17-T26 and mutants M23, M28-M34, M44, M46, M65. Use the Stage 1 API above; refusal codes need one text each. No device rows owed by Stage 1 (no UI).
