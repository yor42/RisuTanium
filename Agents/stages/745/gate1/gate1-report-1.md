[REJECT]

# Gate 1 review, #745 plan r2 (opus-reviewer, round 1)

## Summary
- Stage A is sound in mechanism. U1 holds at the pure level: I ran a scratch vitest against c75f83029 source. An untagged object remove at index 0 of a V2-mode list, one at index 2 of a Lua list, and `nonEntry` removes all complete, parse strictly after a JSON round trip, plan, invert to the same bytes, and parse inside a whole owner record (character and module). Stage A needs no history-core change, and the row-0 T3 exemption is confined to the new builder.
- **Blocking (stage B, MC-6707/MC-350):** the size check looks at the wrong history entry, and the plan contradicts itself on undo. An undo can carry an emptying `objListSet`, for example the undo of a revert of a Reset. That undo moves the step holding the old value to `undone`, but the check examines the top of `done`. I10/MB16 say the undo direction is never checked. Read that way, a reachable sequence loses the old value silently. Read the literal way, the check can refuse an undo that should land. F1.
- **Blocking (stage A, MC-6706 clarification):** the plan sends every tagged repair in the whole-list body (a) to step-Undo. Its stated premise, "Restore refuses while row 0 is damaged", is false when the removed row is row 0 itself. S4 says Restore is accepted then, and the ruling is "Restore where Restore can apply". F2.
- Q7 is settled by the MC-6706 clarification as option (a). The plan still marks it open (F3, editorial).
- No product question was found that the grilling missed. F7 is offered only in case the maintainer wants to rule on it.

## Findings

### F1. SUBSTANTIVE, blocks-merge (data loss, MC-6707/MC-350). Plan sections: Stage B "Size refusal (MC-6707)", I10, S14, RB10, MB16.
**Mechanism (traced in source):**
- `planRevert` stores the inverses of the reverted steps as the new step's ops: `historyModel.ts:2530` (`objOrder = ... map(invertObjOp)`), recorded at `:2842`. A revert of a Reset `X → []` therefore lands a step whose op is `[] → X`, and that step holds X. The restore line behaves the same way (`:3206`).
- An undo of that step plans the inverted ops (`historyModel.ts:2055`), so it executes `X → []`, and `objExecuted` carries them (`:2069`). The replay intent passes `objExecuted` on (`ownerHistory.svelte.ts:1216`), and `applyReplayMove` moves the step from `done` to `undone` (`historyModel.ts:3613-3619`, `:3633`).
- The plan's trigger, "executed ops include an emptying `objListSet`", fires on this undo. But `keepsNewestStep` tests whether the top of `done` is kept, and after this undo the step holding X is the top of `undone`. The walk visits `undone` before `done` (`studioHistoryStore.ts:671-694`).

**The two contradictory readings:**
- **Reading 1 (I10, MB16: the undo direction is never checked; an implementer would exempt `direction === 'undo'`).** This sequence loses data:
  1. Reset X lands and is kept.
  2. Further large steps are made on the owner.
  3. The user reverts to before the Reset. The revert step holds X plus the inverses of those steps and exceeds the owner cap. The save trims it, and the older Reset step goes with it (the walk stops at the first entry that does not fit, `:657-661`). Nothing is lost yet, because X is live.
  4. The user undoes the revert. The list becomes `[]`, and the only step holding X is too large to be stored.
  5. X is gone after the next save and a reload. No refusal and no message.
- **Reading 2 (the literal trigger rule).** The undo of a revert of a Reset is checked against the top of `done`, which is often the Reset step itself, also holding X. Example: `done = [Reset(X), Revert(X)]` with 2X > cap ≥ X. The moved Revert step fits, but the Reset step does not, so the undo is refused with "This list is too large to keep in History, so it was not replaced". That undo would have kept X safely.
- Reading 2 never loses data, because `undone` is walked before `done`. But it is a spurious refusal, and it is the opposite of what I10 says.

**Required plan change:**
- Replace "keeps the newest done step" with "keeps the step this landing carried". For a new step, a redo, a revert or a restore line, that is the top of `done`. For an undo, it is the top of `undone`. Name the step by id. The check is "that step is in the stored walk's kept set".
- Replace I10's "the undo direction is never size-refused" with "an undo is checked only when its executed ops empty the list, and then on the moved step". Keep the undo of the Reset itself unchecked (its executed op is `[] → X`, which does not empty).
- Replace MB16 with "the check targets the top of `done` on an undo landing". It must fail two new RB10 rows:
  - an undo of a revert of a Reset where the moved step fits but the top of `done` does not: lands;
  - the same where the moved step does not fit: refused, and the live value, mark count, record and save are unchanged.
- A `noWrite` landing still cannot carry an emptying op. I verified this: the `already` witness of an undo of `[] → X` needs live `[]`, which r1's witness rule refuses.

### F2. SUBSTANTIVE, fix-in-this-PR. Plan sections: Stage A "Toast (MC-6706)" Undo bullet, RA15, MA14, K9.
- The plan gives a tagged repair in body (a) a step-Undo toast "whose item `liveSpanOf` refuses while row 0 is damaged". That premise holds only when the removed row is not row 0.
- Counter-case: in (a), with row 0 a damaged V1-mode object, the remove is tagged `v1` at index 0 (plan table). Suppose the new row 0 is editor-readable V1, or the list is now empty. Then `liveSpanOf` returns `'v1'` (`scriptMode.ts:50-55`). The restore inserts at index 0 (`triggerRestore.ts:60`). The T3 after-check passes, because the re-inserted row read V1 as row 0 at build time (`:65`).
- So Restore can apply. The plan's own S4 says so, and the MC-6706 clarification says such a row gets Restore.
- **Fix:** decide the action after landing from the live list, not from the view. Restore when `op.landedDeletedId() !== null` and `liveSpanOf(liveRows)` equals the span the builder stamped; else Undo of the step. That covers (b) and (c) unchanged, and (a) per case. Update RA15 (add the (a) row-0 tagged case → Restore), MA14 and K9.

### F3. EDITORIAL. Plan sections: STATUS line, Summary "Open: Q7", Open items Q7, RA15/MA14 "blocks" notes.
The MC-6706 clarification (`Agents/mc/745-plan.md`) chose "Restore if possible, else Undo". The plan should mark Q7 closed and drop "OPEN PRODUCT QUESTIONS" and the blocking notes. Class: fix-in-this-PR (wording).

### F4. EDITORIAL, fix-in-this-PR. Plan section: Stage B "The refusal".
- The refusal is hard-coded `list:'trigger'`. Take it from the emptying op's `list`.
- Name every surface that shows a `tooLarge` refusal. `StudioHistoryPanel.svelte:183` and `StudioRestoreSheet.svelte:169` read `objRefusalText`. The asset toast's Undo (`studioToasts.ts:264`) uses `refusalTextOf`, which ignores `obj`. After F1, an undo can be size-refused, so the Reset/repair toast's Undo would show the generic precondition text.
- Either accept that generic text as a one-line known limitation, or route `obj` there too. Note that `studioToasts.ts` is "unchanged" in the plan's file list.

### F5. EDITORIAL, known-limitation. Plan sections: Risks K6′, I8.
- MC-6707 is enforced at landing only. A Reset step that was kept can later fall out of the stored walk: newer steps push it past `MAX_DONE`, or a newer step or deleted item uses up the byte cap. The walk visits `deleted` and `undone` first, then `done` newest first, and stops at the first entry that does not fit.
- This is the I8 cap trade-off, but the plan should state it in one line next to K6′, so nobody reads MC-6707 as a permanent guarantee.

### F6. EDITORIAL, fix-in-this-PR (records).
- The dispositions table says grill item 2 (an item that is listed but refused while row 0 is damaged) was "accepted ... folded into MC-6704".
- MC-6704's text does not record that acceptance. Record it in the session's `Agents/mc/745-plan.md`, or as a PR known-limitation line.

### F7. EDITORIAL, known-limitation (or a product question if the maintainer wants it).
- A list whose row 0 is not an object reads `v1` (`scriptMode.ts:37-44`, and `scriptMode.test.ts` "modeOfRows(['x', LUA])" is `'v1'`). So in `["x", LUA_ROW, {damaged}]` the damaged object row is tagged `v1` by the plan's table. It could later restore into a V1 list, even though the list was effectively Lua.
- This is consistent with spec 4.3 ("the live mode at build time") and is not an MC-6704 cell. The span table should say so explicitly, so the coder does not treat "row 0 is a non-object" as a Lua cell.
- The grilling did not ask about it. I do not consider it blocking.

### F8. EDITORIAL, fix-in-this-PR (test precision).
- RA17's pre-fix failure ("`studio-scripts-unreadable-row` absent in the Lua body") is a proxy for the defect.
- Also assert the absence of `studio-scripts-unreadable-remove` on c75f83029, and its presence after the change, so the reproducer names the missing action itself.

## Rebuttals from the previous round
None. This is the first Gate 1 round on this plan.

## Checks against the brief's failure scenarios
- **A repair step that undoes or redoes to different bytes:** none found for stage A. Scratch-executed: the inverse plan rebuilds `JSON.stringify` byte-equal lists for the V2 row-0 object, the Lua index-2 object and five `nonEntry` values. The service level (`ownerHistory`, delta store) was not executed; RA0 covers it.
- **A stored record an older or this build misapplies:**
  - Stage A: none. Its ops parse at c75f83029 (`parseObjOp` and `parseOwnerRecord`, executed), and a tagged `v2` at index 0 is still refused (control, executed).
  - Stage B: r1's unknown-op refusal is unchanged (`historyModel.ts` parse path; the store comment at `studioHistoryStore.ts:81-99`).
- **A write not marked for save:**
  - Stage A uses the unchanged writers.
  - Stage B: r1's `writeObjInPlace` inside `writeLiveCharacter`, and `replaceModuleSlot`, were re-checked at the cited ranges (`studioSetters.ts:765-777`, `:905-925`).
  - The size check sits before `getMarkCount()` and the writes (`ownerHistory.svelte.ts:1457-1490`). The order is correct, subject to F1.
- **A row-0 T3 exemption that leaks to other builders:** none. T3 is enforced only in `triggerOps.ts` `finish`/`keepMode` and in `triggerRestore.ts:65`. The planner has no mode check (grep of `checkTriggerModeKept`, `liveSpanOf` and `modeOfRows` across non-test source: no history-core caller besides `triggerRestore`).
- **A stage B write before the step is known to be kept:** order correct (plan → land → check → write → commit → save). The `land` closures are `commitStep` and `applyReplayMove`, which return new objects and assign nothing to the slot (`historyModel.ts:3548-3600`, `:3604+`). The slot is assigned only at `:1419` and `:1490`. Purity was confirmed by reading. The defect is the check's target (F1).
- **A restore across modes (MC-4114):** the MC-6704 cells are untagged (verified: no span is emitted). F7 notes the non-object-row-0 V1 case.
- **Data lost silently (MC-350):** F1, Reading 1.

## Naming checks (plan vs source at c75f83029)
All cited lines were re-opened and match:
- `objectListOps.ts:762-765, 935-963, 1066-1067, 1103-1127, 611, 712`;
- `triggerOps.ts:143-146, 193-208, 236-238, 291-308, 340-356`;
- `ownerHistory.svelte.ts:358, 1351-1515, 1612-1614, 1864`;
- `studioHistoryStore.ts:17-25, 621-698`;
- `historyModel.ts:1058-1064`;
- `objListCopy.ts:38-57`;
- `objectLists.ts:164-180`;
- `StudioScriptsForm.svelte:94-105, 225-230, 396-405, 425-474`;
- `StudioScriptsRows.svelte:38-68`;
- `StudioTriggerEvents.svelte:44-61, 191-231, 655-714, 684`;
- `studioToasts.ts:234-313`;
- `toastHost.svelte.ts:67-80`;
- `studioHistoryService.svelte.ts:137`;
- `triggerOps.test.ts:151`.

The production cap is the default `CAP_BYTES`, through `studioStoreWorker.ts:13` → `createStudioStoreIdb()` (`studioStoreIdb.ts:81`). The plan says "store proxy"; the worker is the actual owner (trivial).

## Stage split, tiers, slot, ordering
- **Stage A is not history-core.** It edits no slot file (`triggerOps.ts` and the Svelte files are outside the slot list), so slot NO is correct.
- **Stage B is ★ and runs alone.** It edits `historyModel.ts`, `ownerHistory.svelte.ts`, `objectListOps.ts`, `objectLists.ts`, `studioSetters.ts` and `studioHistoryStore.ts`. The senior-advisor challenge is correctly required.
- **Tiers and models** (Tier 2, Opus coders, opus-reviewer at Gate 2) fit the contracts named.
- **Ordering:** SC-11 after A, with SC-11 and B serialized on `StudioScriptsForm.svelte`, is correct. #707 can run in parallel.

## Required tests and mutants
- **Classification:** RA0 is C (pure level executed PASS here). RA1-RA9, RA13 and RA15-RA17 are R. Their pre-fix failure is "no button" on c75f83029, which fails for the intended reason (the missing action), with F8's precision note. RA10 and RA12 are C. RB9 is D. RB10/RB11 are R against stage-internal bases.
- **Gaps:** add the F1 rows to RB10 and the F2 row to RA15, and reword MB16 per F1.
- **Mutants:** MA11-MA17 and MB13-MB15, MB17 and MB18 are meaningful and map to tests that can kill them.

## Simpler path (advisory, MC-777)
- **Stage B size check.** Do not factor `take` out of `walkOwner` into a second walk (the MB15 parity risk). Reuse the existing exported planner, as `storedSizeOf` already does (`studioHistoryStore.ts:782-784`): `planFull({ ...next.record, ownerKey }, 'probe', ownerCapFor(cap), new WeakMap()).baseline.parts.has(stepPart(carriedStepId))`. It is the same measurement by construction: no new walk, no shared-`take` refactor, and "is this step id kept" falls out directly. That also fixes F1's targeting. The cost is serializing the kept record, which is bounded by the 2 MB owner cap and is what RB9 measures anyway.
- **Stage A.** None found. It reuses shipped op shapes, and the complexity comes from the four views, not from the history core.

## Evidence
- **Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\745-plan`, HEAD c75f83029. Its only status entry is the untracked `Agents/mc/745-plan.md`, both before and after my run (`git status --short`). `node_modules` is a junction to the main checkout's.
- **Executed (scratch, outside the repository):**
  - Command: `node node_modules/vitest/vitest.mjs run --config <scratch>/vitest.scratch.config.mjs --reporter=verbose --silent=false`, run from the worktree.
  - Config: root = worktree, `environment: node`, no Svelte plugin, test dir = scratch.
  - Result: exit 0, 9/9 tests passed.
  - Observed `already` witnesses: untagged object remove: redo-already and undo-already both ok. `nonEntry`: redo-already refused, undo-already ok. This matches the `:1088` rule and r1's RA0 text.
  - Not executed: the service-level and Svelte rows, and any stage B code (it does not exist yet). F1 and F2 are traced by reading, with the cited lines.
- **Read only:** PLAN-r2.md, PLAN-r1.md, grill.md, sizing.md (an input, not evidence), `Agents/mc/745-plan.md`, the spec T1-T4 lines (`SCRIPTS_SPEC.md:529-574`), and the source above.

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\745\g1scratch\u1.test.ts` (scratch diagnostic)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\745\g1scratch\vitest.scratch.config.mjs`
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\745\g1scratch\u1-run.txt` (run output)
- This report. No repository writes, no git or index operations.

## Open items
- F1 and F2 need a plan revision. A routine re-review should check that the F1 rule names the carried step by id and that RB10 has both undo-of-revert rows.
