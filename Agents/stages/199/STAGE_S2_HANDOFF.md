# #199 stage 2 handoff: update an installed card from a file (UI)

Branch claude/199-s2 from origin/main d9a68803f, one PR, "Closes #199" (Stage 2 is the last stage of the plan; Gate 2 passed). Plan: `Agents/stages/199/PLAN.md` rev 5.2. Decisions: `Agents/mc/199-plan.md` (MC-7350..7355), `Agents/mc/199-s2.md` (MC-7530..7532, orchestrator applications). Tier 2 plan from Stage 1; this stage adds no critical contract (cardUpdate.ts and characters.ts unchanged).

## What Stage 2 delivers
- `GridCatalog.svelte`: hold-menu action "Update from file" for exactly one non-group character; stub, running work or open restore give a message ("nothing was updated") and no file chooser; the menu guard is released before the native chooser and a finished chain never clears a newer menu's guard.
- `src/ts/cardUpdateFlow.ts`: one-item `runImportBatch` with its own title; the item reads with `returnCharacter` and returns `declined`, so no "Imported" card and no Undo record; refusal, decline, Cancel and `unreadable` open no sheet; `shapeIncoming` and `summarizeUpdate` run once, outside reactive tracking; the target is re-checked after the read; Update calls `applyCardUpdate`; success posts the Restore toast (`postUndoToast`), one text per apply and Restore refusal code.
- `src/lib/UI/Home/CardUpdateSheet.svelte`: plain text only (no `{@html}`), names side by side, version, thumbnails, greetings warning, per-section tick boxes, counts, "will remove N", flags, disabled reasons, module and post-history notes, Update disabled unless a ticked section changed.
- `en.ts` group `cardUpdate` plus all 7 locales (translator). Korean is provisional (maintainer owns it): see `translator-report` list in the PR body.

## Tests and evidence
- New: `GridCatalog.cardUpdate.svelte.test.ts`, `CardUpdateSheet.svelte.test.ts` (jsdom), `cardUpdateFlow.test.ts`, `cardUpdateFlow.svelte.test.ts`; 3 existing GridCatalog menu tests got index shifts for the new first item (no assertion weakened).
- Gate 2 (fresh adversarial-reviewer, Sonnet; no critical contract touched): round 1 [REJECT] on one test-only finding (3 type errors in the new flow test); remediated test-only; remediation re-check by a fresh reviewer (see PR body for the verdict). Two EDITORIAL known limitations: Escape in the sheet does not stop other window listeners and the sheet has no focus trap; a throw from `runCardUpdate` is not caught in the menu handler (the guard still resets).
- A real defect found by the tests and fixed in this PR: `versionLine` used `{{old}}`/`{{new}}` but `fillLang` fills single braces; now `{old}`/`{new}` in all 8 files.

## Known limitations (PR body)
Snapshot purged by upstream after 3 days; orphan incoming assets after a Cancel are swept by a later page load; the failure headline says "import"; stale clamp index (G1-ADV-3 E2); newGenData/screen-mode mismatch (PLAN.md Risks E3 a-c); the no-false-change fixed point holds for characters installed by this build's builder (E4), so Update may be enabled for older characters.

## Device rows owed
The plan assigns none. A visual check of the sheet on the Note 9 (long Korean strings, 11-row sheet on a small screen, native file chooser) is advisable and is lane A's call; no row was run.
