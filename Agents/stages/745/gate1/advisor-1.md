PROCEED WITH CHANGES: a new obj-family op is the right mechanism and stage A can start now, but stage B's stored shape should be list-generic before it becomes permanent, and its "History keeps the step" rule covers size only; two maintainer questions and eight plan changes follow.

# #745 plan r2, stage B challenge (senior-advisor)

## Summary

- Trigger for this escalation: Tier 2, persisted format, expensive to reverse (gates.md size tiers). It applies.
- Scope read: PLAN-r2.md, PLAN-r1.md (stage B is "as r1"), sizing.md, `Agents/mc/745-plan.md` (MC-6700..6709), and source in worktree `C:\Projects\RisuAI\.claude\worktrees\745-plan` at c75f83029 (clean except the untracked MC file). Everything below is reading, not execution. No test, typecheck or scratch run was made.
- Answers to the brief's five questions:

| Question | Answer |
|---|---|
| Smallest shape; could it reuse `nonEntry`, `propSet` or `created`? | A new op is justified. None of the three can express it, and neither can a fourth candidate the plan did not consider (a registry `set` path with `keepForeign`). Reasons are under DO NOT. |
| Future-proof for the other lists? | No. Lore and regex have the same failure in source, and the plan's parser and label rules accept the trigger list only. A later list would need a second format widening (changes 1 and 2). |
| MC-6707 check order sound? | The order (plan, land, check, write, record, save) is sound; `land` is pure. The predicate is incomplete: it passes in every state where History stores nothing (change 6), and the step is not saved at once (change 7). |
| Older-build refusal clean? | Yes, by the three conditions of the version rule, confirmed by reading. Two limits on what "kept" means should be written into the plan (change 10). |
| Stage A independent of B; order right? | Yes to both. A edits no history-core file and uses only shapes c75f83029 already parses. B needs only A's `run(op, options)` widening and shares four files. |

- Blocking caveat: changes 1 and 6 are a persisted-format scope choice and an error-behaviour choice. The approval matrix puts both with the maintainer. Stage B's Gate 1 should not close before they are answered. Stage A is not affected.

## ROOT CAUSE

Two premises in the stage B plan are narrower than the source.

1. **The plan treats a non-array list as a trigger problem.** r1 keys the parser on "`list` must have a restore rule; only `trigger` has one". In source the restore rule only selects which refusal a non-array list gets, not whether the list can be non-array:
   - `listOfHolder` returns null for any present non-array value, for every list and holder (`studioSetters.ts:186-192`; readers at `:209-212` and `:341-344`).
   - Completion then refuses every draft on that list (`objectListOps.ts:906-909`), and the writers skip it (`studioSetters.ts:774-777`, `:912-923`).
   - The restore rule adds only the named `unreadable` refusal (`objectListOps.ts:825`, `:1062-1064`).
   - The regex builders return null for a non-array (`regexListOps.ts:48`, `:113`). The lore pane shows a non-list as an empty list (`StudioLorePane.svelte:121-127`), so an edit there is refused with no named reason.

   So lore (character, chat, module) and regex (character, module) have the same failure today, with no repair.

2. **The plan treats "History would not keep the step" as a size question.** The store keeps nothing at all in several states the size check cannot see:
   - phase `memoryOnly`, six reasons (`ownerPhase.ts:101`);
   - phase `ready` with reason `unwritable` (`ownerPhase.ts:105`, `:202-203`);
   - a save that answers `kept`, `unwritable` or `notLoaded` after the step landed (`studioHistoryStore.ts:38-42`). P14's "the save never refuses" is therefore inaccurate.

   r2 chose "the check applies in every phase, `memoryOnly` included" as a deterministic default. In `memoryOnly` that means a step that will never be stored passes the check against the default cap.

## MISSED INSIGHT

- **The asset family already has the rule MC-6707 asks for.** `removalRefusal` (`ownerHistory.svelte.ts:1616-1633`) refuses a removal-type write "before anything changes" when it "cannot be undone later": `memoryOnly`, and `ready`/`unwritable`. It is called on both landing branches (`:1411`, `:1435`). A removal-type write is also saved at once instead of after the debounce (`:1493-1499`). Stage B's replace is the same kind of write: History holds the only copy of what was removed.
- **#720 made its widening list-generic from the first day.** The `objInsert`/`objRemove` parser has no list condition for a non-object element (`objectListOps.ts:588-639`; type comment `:57-59`, "Every list shares this one shape"). That is why regex (#713) and now trigger stage A reuse it with no format change. MC-4861 records the reason: "so the regex follow-up needs no second history-core change" (`Agents/Maintainer-Context.md:41866-41870`). Stage B departs from that precedent.
- **A fourth reuse candidate exists and should be rejected on the record.** `biasFix` (#729) repairs a stored list of the wrong shape through a registry `set` path with `keepForeign`, with no new op (`fieldRegistry.ts:219-221`, rule at `:31-33`). It does not fit the trigger list; the reason is under DO NOT. Gate 1 is likely to ask.
- **The compiler does not enumerate the writer sites.** r1 says "exhaustive switches; `pnpm check` enumerates them". The writers are if-chains or statement switches that drop an unknown write silently: `writeObjInPlace` (`studioSetters.ts:758-809`), `applyCharacterWrites` (`:862-867`), `buildWrittenModule` (`:937`), `applyChatWrites` (`:1092-1100`).

## RECOMMENDED STRATEGY

Keep the mechanism (one new obj-family op, symmetric `before`/`after`, exactly one side an empty array, the other a non-array non-null JSON value, version stays 2). Keep the stage order. Make these changes to the stage B plan before Gate 1. Raw count 10, listed 10, COMPLETE.

**Stored format (permanent once a release-signed build writes it)**

1. **Accept the op for every object list the owner kind holds.** Ask the maintainer first (persisted-format scope; recommended: yes).
   - Parser: any `ObjListName`. Kind acceptance: `holdsObjList(kind, list)` alone (`historyModel.ts:129-131`), which admits lore on a chat record. Drop "must have a restore rule" and "never on a chat record".
   - Planner carve-out and completion key on the op, not on the restore rule.
   - Builder, button, texts and refusal copy stay trigger-only. Those are memory-only and can change later without a format step.
   - Cost: the writer paths for the other holders must be proven now, because a record another build wrote can be replayed by this one. Add service-level rows (reset, undo, redo) for lore on character, chat and module and regex on character and module, built from a test draft with no UI. `applyChatWrites` needs the new write named; nothing else reaches a chat.
   - If the maintainer prefers trigger-only: record that a later lore or regex reset costs a second history-core stage and a second class of record older builds refuse.
2. **Accept the `reset` label action for every list, like every other action.** `parseObjLabel` has no per-list action rule (`objectListOps.ts:721-750`); kind acceptance is `objLabelAllowedFor` (`historyModel.ts:148-150`). `loreStepText` is an exhaustive switch with no default (`objListCopy.ts:77-100`), so adding the action forces a lore text at compile time whether or not the parser accepts it there. Regex and trigger fall back (`:153`, `:187`). Replace RB1's "`reset` label refused off `trigger`" and mutant MB12 with "refused on a list the owner kind does not hold".
3. **State the planner rule on the working state, not on the raw live value.** r1 says the inverse needs "the raw live value ... exactly an own empty array". The planner applies ops to a working copy read once per list (`objectListOps.ts:1049-1055`, splices at `:1113`, `:1125`). In a composite (a revert or restore line: removes, then the inverse set) the live list still has its rows when the set is checked, so the rule as written can never pass.
   - Rule to write: one working state per list (rows, or a non-array value), seeded by one read. Forward: working state is a non-array equal to `before`. Inverse: working rows are empty and the stored property is a present array.
   - Add a mutant "inverse checks the live value instead of the working list", killed by RB7.

**Plan completeness**

4. **Name the third T1 site.** `unreadableTableListOf` (`objectListOps.ts:820-830`) runs before completion in the obj-intent path (`ownerHistory.svelte.ts:1088-1093`) and refuses any draft on a restore-rule list the reader cannot read. r1 names completion and `applyOne` only. Without a carve-out the reset draft never reaches completion. RB2 would fail and expose it, so this is completeness, not a silent risk.
5. **Replace "pnpm check enumerates them" with a site table.** `'objSet'` or `'propSet'` literals outside tests: 66 occurrences in 10 files (command under Evidence; file-level list COMPLETE, per-site dispositions not done, PARTIAL). The table gives each site "handles the new op" or "ignores it, because ...". The session adapters (`groupTarget.ts` 4, `presetTarget.ts` 2) are in the second group: their readers offer no raw list, so no plan reaches them.

**MC-6707 (the size refusal)**

6. **Decide what happens where History stores nothing.** Ask the maintainer (error behaviour MC-6707 does not cover).
   - Option A (recommended): refuse there too, reusing `removalRefusal`'s predicate. It follows MC-6707's stated purpose and the asset precedent.
   - Option B: land it, with Undo for the session only, as stage A's untagged removes and the #720 lore and regex removes do (MC-4860).
   - Consequence of A for the maintainer: a page without Web Locks that is not Tauri is always `memoryOnly` (`studioClaimLocks.ts:32-35`, `ownerPhase.ts:158-159`). The hosted build over plain HTTP is such a page (INFERRED: Web Locks needs a secure context). There the repair would never be available. Tauri builds, Android included, are not affected.
   - Either answer replaces r2's "all phases" default and adds rows to RB10.
7. **Save at once after an emptying landing**, as a removal-type asset write does (`ownerHistory.svelte.ts:1493-1499`). Otherwise the only copy of the old value sits in page memory for up to 5 s (`ownerPhase.ts:11-12`; `ownerHistory.svelte.ts:871-880`) while the owner's own data save runs on its schedule. This narrows the window; it is not a guarantee, and the plan should say so.
8. **Get the answer from the real save planner instead of refactoring the walk.** `studioHistoryStore.ts` calls itself a frozen contract (line 1), and `take` is a closure over the baseline and memo (`:635-669`). `storedSizeOf` (`:781-784`) already shows the pattern: run the full-save planner on the record and read the result. The same call yields the kept parts; the check is whether the top `done` step is among them. No change to `walkOwner`, and mutant MB15 (a re-derived formula) cannot arise. Also pin the cap: production builds the store with the default (`studioStoreWorker.ts:13`, `studioStoreIdb.ts:80-81`) and the service passes none (`studioHistoryService.svelte.ts:124-138`), so add a guard that the service default and the store default are the same constant.
9. **Word the refusal by its real condition.** The walk takes deleted items first, then `undone`, then `done`, and stops for good at the first entry that does not fit (`studioHistoryStore.ts:621-627`, `:671-694`). A small list is therefore refused when Recently deleted alone fills the owner's 2 MiB share (`:17-25`). "This list is too large to keep in History" is then false. The English key should say History has no room for the change.

**Older builds**

10. **Record what "clean" covers.** Confirmed by reading at c75f83029:
    - an unknown op returns null (`historyModel.ts:709-765`), which refuses the step (`:772-787`), the record (`:894-912`) and the owner read (`studioHistoryStore.ts:483-486`); the unknown label action refuses it a second time;
    - the load classifies as foreign (`:516-524`, `:538-541`);
    - the next save copies the header to `xh:` and writes a fresh generation without deleting the newer one (`:575-595`, `:869-872`, `:879-881`).

    Two limits belong in I7 and K3:
    - "Kept" means left in place. The `xh:` key is only tested for existence (`studioStoreIdb.ts:188-190`, `:245-256`); nothing reads it back. After an older build has written its own record, no build can Undo the replace.
    - The set-aside protects only the owner that was loaded. Eviction works from headers alone and deletes whole records of owners the build never loaded (`studioHistoryStore.ts:788-816`, `:874-878`).

    RB8 should assert both halves at the store level on c75f83029 (the load answers unreadable; the first save leaves every key of the newer generation and adds `xh:`).

**Consequence of MC-6707 the maintainer should know (not a reopening).** The check guarantees the step is kept at the moment it lands. The old value is still lost later, by rules that already apply to all History:
- 100 newer steps;
- newer steps or deleted items filling the owner's share (a step that just fits is dropped by the next edit);
- edits to other characters or modules pushing the whole store past 4 MiB, which evicts the least recently touched owner's record whole;
- History is in IndexedDB only, so it is in no backup and on no other device.

r1's I8 names only the first two. A headroom rule (refuse above a fraction of the share) would be a new product choice; none is proposed here.

**Stages.** Split Gate 1 by stage so A is not held by B's two questions. Run RA0 as a scratch diagnostic before the stage A coder starts (see below).

## NEXT INVESTIGATION

1. **Maintainer, format scope (change 1).** Yes: the plan adds the generic acceptance and the lore and regex rows. No: the plan stays trigger-only and records the cost of a later list.
2. **Maintainer, unstored phases (change 6).** Refuse: reuse the removal predicate; RB10 gains `memoryOnly` and `unwritable` rows. Allow: the plan states that MC-6707 does not hold there, and the toast is the only way back.
3. **RA0 before stage A coding.** Pass: A proceeds as planned, outside the history-core slot. Fail: A needs a history-core change; fold it into B's widening as one format change instead of two. My reading found no trigger-specific refusal of an untagged remove (`objectListOps.ts:588-639`, `:1103-1127`; the row-0 rule needs a span, `:1066-1067`); that is reasoning, not a run.
4. **O1, whether any producer can store a non-array list.** Kept verbatim by the card decoder and the save codec: fixtures are producer-built. Normalised away by every producer: tell the maintainer before stage B is built, since MC-6703 was chosen over deferral "until the state is seen".
5. **RB9.** Record the largest old value that lands with 0 and with 50 deleted items, and the check's time, as planned. If the planner-based check (change 8) takes long enough to notice on the dev PC at 2 MiB, report the number; do not optimise before measuring.

## DO NOT

- **Do not reuse `propSet`.** Its values are objects only (`objectListOps.ts:62`, `:568-580`). Its writer is character-only and uses the prop name as the property name (`studioSetters.ts:760-773`; `objectLists.ts:182-185`), while the list is `triggerscript` on a character and `trigger` on a module. The planner keeps props and lists in separate working maps (`objectListOps.ts:1043-1061`), so later list ops in the same step would not see the replace.
- **Do not reuse `created`.** It marks the first insert into an absent list, and its undo deletes the property (`objectListOps.ts:919-932`; `studioSetters.ts:995-1000`). It has nowhere to hold an old value.
- **Do not reuse the #720 `nonEntry` shape.** It names one element of an array; the planner requires the list to be readable first (`objectListOps.ts:1106`).
- **Do not use a registry `set` path with `keepForeign`.** The trigger list's rows belong to the obj family. A step's obj ops are planned once against the live list before any other op (`historyModel.ts:2049-2056`; revert at `:2537`), so a `set` on the list and obj ops on its rows cannot be ordered inside one revert. The bias list has no row ops, which is why it works there.
- **Do not raise `HISTORY_FORMAT_VERSION`.** A widening older builds refuse whole keeps the version (`studioHistoryStore.ts:81-86`, MC-1827).
- **Do not extend the size refusal to other steps.** That would change every Studio edit and is a product decision nobody has made.
- **Do not design recovery for set-aside records.** The rule is that bytes are kept; reading them back is out of scope (MC-011).

## UNCERTAINTY

- Nothing here was executed. Line references are from c75f83029 in the 745-plan worktree.
- Web Locks being absent on plain HTTP is from platform documentation as I recall it, not from a run.
- In-place downgrade of a release-signed Android build is assumed impossible without an uninstall; if so, the older-build path matters on desktop and hosted only.
- Whether a user can empty Recently deleted (the way out of a change-9 refusal) was not traced.
- `canonicalJson` and `toPlainJson` on lossy values (r1's "lossy copy is refused") were not opened.
- `MAX_DONE`, `MAX_UNDONE` and `MAX_DELETED` values are taken from the plan, not reread.
- Stage A was checked only as far as its independence from B.
- r2's status line still says "OPEN PRODUCT QUESTIONS" for Q7, which the MC-6706 clarification has since answered.

## Evidence

- Files read: `objectListOps.ts` (1-200, 400-1327), `objectLists.ts` (whole), `studioSetters.ts` (160-235, 320-370, 740-1100), `historyModel.ts` (100-150, 505-545, 700-800, 894-960, 1820-1900, 2035-2100, 2255-2330, 3530-3716), `ownerHistory.svelte.ts` (855-1300, 1335-1530, 1600-1650), `ownerPhase.ts` (whole), `studioHistoryStore.ts` (1-140, 380-891), `studioClaimLocks.ts` (20-45), `studioHistoryService.svelte.ts` (100-145), `triggerRestore.ts` (1-69), `objListCopy.ts` (36-58, 77-250), `StudioScriptsForm.svelte` (36-48, 183-192, 422-438), `StudioLorePane.svelte` (119-128), `regexListOps.ts` (44-50, 108-114), `modeStep.ts` (1-30), `Maintainer-Context.md` (41858-41880), `docs/workflow/gates.md`.
- Site inventory command (Git Bash, in the worktree): `grep -rn "'objSet'\|'propSet'" src/ts src/lib --include=*.ts --include=*.svelte`, filtered to drop `.test.`, `test-helpers` and `/tests/`, counted per file. Result: `groupMembers.ts` 1, `groupTarget.ts` 4, `loreListOps.ts` 1, `loreSettingsOps.ts` 6, `presetTarget.ts` 2, `regexListOps.ts` 1, `studioSetters.ts` 5, `triggerOps.ts` 2, `historyModel.ts` 12, `objectListOps.ts` 32. Total 66.
- Aside-mark readers: `grep -rn "asideMarkKey\|ASIDE_MARK_PREFIX\|asidePresent\|asideTaken" src/ts/studio`, tests dropped. 22 matches in 2 files (`studioHistoryStore.ts`, `studioStoreIdb.ts`); every read is a key-existence test.
- No repository file was written. The only file written is this one.
