# Stage handoff: E5 (#2643), Iris v2 create and delete character cards

## Completed
- PR from `claude/irise5` off origin/main 00b360957; `Closes #2643`, `Refs #2375, refs #2377`. Tier 2 critical (asset lifecycle, dirty-tracking dependencies, persisted card format).
- Plan: `Agents/stages/2643/PLAN.md` (revision 2, R1 updated after Gate 2). Gate 1 (opus-reviewer): round 1 [REJECT] (F1 create wrote the character before the outcome, so repeat taps after a refused outcome write duplicated characters; F2 the lore seed skipped the existing lore validator), round 2 [EDITORIAL] (E1-E7, binding on the implementation).
- Gate 2: opus-reviewer [EDITORIAL] (G2-E1..E7) and adversarial reviewer [EDITORIAL] (one copy finding; 18 scratch hunk reverts, all killed by their rows). Fixes applied, then an independent incremental re-check (`gate/g2-recheck.md`). Reports in `Agents/stages/2643/gate/`.
- Rulings (`Agents/mc/irise5.md`): MC-15450 product ruling (a delete card may trash a private character); MC-15451 scope cut (no Undo for create; UI-2 #2648).

## Architectural decisions
- Two tools, `iris-propose-character-delete` and `iris-propose-character-create`, `free` rows under `internal:iris` (I2). Proposal parsing in `irisLifecycleProposal.ts`, tool glue in `irisLifecycleTools.ts`; both load by dynamic import (I7), guarded by N1 with load counters.
- Stored items follow design section 3: delete `target:{k:'character', id}`, create `target:{k:'new-character'}` with no id, `fp` of `{}`. `readIrisCard` dispatches lifecycle tools before any target rule and never caches them; delete facts (name, chats, assets, 30-day restore) are read live.
- Commit order: the outcome is written to the conversation first through the existing outcome writer; the library write (trash via `characters.ts:trashCharacterBySlot` wrapping `trashSlotsNow`, or create via `createCharacterFrom`) runs only when that write succeeded. The `applying` key is taken before the first await. Crash states are listed in PLAN.md R1; none duplicates a character or loses data.
- Delete re-resolves the slot by chaId with the `visibleCharacterIds` predicate (sole holder, not a group, not trashed, not hidden); private is allowed (MC-15450); not-open follows MC-14711. Undo through `libraryUndo.ts:postTrashUndo`.
- Create follows `createNewCharacter`: blank character, named fields, optional lore seed through the shared `loreAddValues` and `parseListArgs` path, top-level end, `markCharacterForSave`, `logChange(chaId,'new')`, never selected. The decided item carries `parts.created`, and the next request's `[Note]` names the character.
- Limits `irisPendingDeleteLimit` and `irisPendingCreateLimit`: default 1, up to 10 only with `irisHigherLimits` (MC-14718, MC-14191); counted per conversation over pending items, stored plus this run, read at run start; each card also counts toward `irisCardLimit`. I9: in `SETTINGS_FIELDS` (`IRIS_FIELDS`), left out of `.bin` export under the Iris-limits kind, kept by `.bin` import (`pageIrisLimits` plus the `importTree.ts`/`importStream.ts` request types).
- UI is minimal (`IrisLifecycleCard.svelte` inside `IrisTurnCards.svelte`, the limit rows in `IrisLimitsSetting.svelte`); proposed text is escaped text only (I10). Visual design is UI-2 (#2648).

## Changed files
Engine: `src/ts/iris/` (irisLimits, irisLimitsSet, irisCardFacts, irisCardSink, irisProposalSink, irisCardLive, irisCardApply, irisListPlan, irisListProposal, new irisLifecycleProposal, new irisLifecycleTools), `process/mcp/` (irisclient, toolCapability, appdata/appDataOwner), `process/utility/` (conversations/irisCards, conversations/irisCardNote, utilityConversation.svelte), `characters.ts`, `storage/database.svelte.ts`. Transfer: `drive/rtb/settingsFields.ts`, `drive/backuplocal.ts`, `drive/binLeaveOut.ts`, `drive/storeImport.ts`, `storage/store2/legacy/importTree.ts`, `importStream.ts`. UI: `lib/Utility/IrisTurnCards.svelte`, new `lib/Utility/IrisLifecycleCard.svelte`, `lib/Setting/Pages/IrisLimitsSetting.svelte`. Locales: all 8 (10 new keys, 4 reworded). Tests: new and extended rows per PLAN.md Required tests, plus `irisLifecycleCodec.test.ts` (coder-added row that killed a surviving mutant).

## Test results
- All plan mutants killed (44 first run; one survivor killed by an added row; T10/T11 mutants; six I9 revert mutants; the T17 `@html` mutant; Gate 2 mutant O killed by the extended N1). T15's cache mutant is argued from code: lifecycle reads return before the only cache access.
- Rebased onto origin/main 80d775633 after E7 (#2646) and E9 (#2644) merged: conflicts only in the key lists of `storeImport.ts`, `importTree.ts`, `importStream.ts` (both sides kept) and the trailing describe blocks of `irisClient.test.ts` (both kept); independent check `gate/rebase-check.md` [APPROVE].
- Broad run on the rebased tree (`pnpm vitest run src/ts src/lib src/lang`): 94951 passed, 17 failed; every failed file passes when run alone (load timeouts while another run shared the machine) except `IrisTurnCards.svelte.test.ts`, whose E5 rows raced the cold dynamic import of the lifecycle card. Its rows now wait for the card with a 5 s deadline (assertions unchanged; `gate/t17-check.md`). `pnpm check`: 0 errors, 9 existing warnings.
- Known slow test, not E5: `irisScriptGraph` T25 can exceed its 120 s limit on a cold transform under load.

## Unresolved / known limitations
- R2: after Undo, the decided delete still says "Moved ... to the trash".
- R3: a stub character shows no counts on its delete card.
- R7: Apply in a read-only conversation silently does nothing (existing E3b behaviour).
- R8: no busy warning.
- MC-15451 (scope cut, UI-2 #2648): no Undo for create.
- Cross-page double apply (Gate 1 r2 advisory): two pages applying the same create before fast-forward give two characters and a parked merge; predates E5 for list-add cards.

## Next stage instructions
- Serialize-on-merge with E7 (#2646) and E9 (#2644): `storeImport.ts`, `importTree.ts`, `importStream.ts`, `settingsFields.ts`, `backuplocal.ts`, the `runSendWith` hunk and `src/lang/*`; the later PR rebases.
- E6 (#2645) builds on these tools and the lifecycle dispatch in `readIrisCard`/`applyHybridCard`.
- UI-2 (#2648) owns the visual design of the create and delete cards and the create Undo (MC-15451).
