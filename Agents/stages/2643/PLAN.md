STATUS: PLAN READY

# #2643 Iris v2 E5: create and delete character cards. Stage plan, revision 2

Intended path: `Agents/stages/2643/PLAN.md` in the irise5 worktree (the Orchestrator places it). Base: origin/main 00b360957 (worktree `claude/irise5`, read 2026-12-23). Revises rev 1 after Gate 1 round 1 [REJECT] (`g1-r1.md`: F1, F2 substantive; E1-E10 editorial).

Tier 2 critical (asset lifecycle, dirty-tracking dependencies, new root keys): opus-reviewer plus an adversarial reviewer (DESIGN section 9, SIZING 4).

Authority: `Agents/stages/2374/DESIGN.md` rev 6 sections 2, 3, 7 item 7, 9, 16, 17. Rulings: MC-13894, MC-13895, MC-14191, MC-14192, MC-14711, MC-14718, MC-14640 (all `Kind: product ruling` except MC-13894 and MC-13895, which predate the tag and keep their force); MC-15450 (product ruling) and MC-15451 (scope cut, follow-up UI-2 #2648) in `Agents/mc/irise5.md`. Builds on E3b (`Agents/stages/2641/`) and the E2b root-key pattern (`Agents/stages/2642/STAGE_HANDOFF.md`).

Labels: **REOPENED** = read in source at 00b360957; **INHERITED** = from the design or the sizing packet.

## Summary
- Two Hybrid-only tools, `iris-propose-character-delete` and `iris-propose-character-create` (`internal:iris`, `free`), stored as E3b card items through a new sink method; `IrisAnyProposal` and `fpOf` stay unchanged.
- Reader and Apply dispatch by `tool` before any target rule (the private refusal included). Create: `target:{k:'new-character'}`, reads `live` when its parse passes. Delete: character rows plus MC-14711.
- **Rev 2, F1:** one commit point per tap. Both lifecycle applies write the conversation outcome first and touch the library only when that write returned ok, through a `commit` callback that `characters.ts` calls after its pure checks and before its first library write. A refused write (read-only record, peer change) creates or trashes nothing, so repeat taps cannot duplicate.
- **Rev 2, F2:** the create seed goes through `parseListArgs` with `LORE_ARGS` names and then through a new `loreAddValues`, factored out of the snapshot add branch, so coupling and key checks are the add path's own.
- Delete applies through `characters.ts:trashCharacterBySlot` (wraps `trashSlotsNow`) and posts `postTrashUndo`. Create applies through `characters.ts:createCharacterFrom`, never selected.
- New root keys `irisPendingDeleteLimit`, `irisPendingCreateLimit` (default 1, range 1..10, above 1 only with `irisHigherLimits`) through every I9 file.
- UI: minimal card plus two settings rows; visual design is UI-2 (#2648).

## Requirements and scope
In: the tools and parse; sink admission with per-tool limits; reader dispatch and live facts; both applies with the outcome-first commit; decided `parts` (with `created`) and `[Note]` lines; the delete Undo toast; the two root keys through I9; settings rows; 10 new and 4 reworded `en.ts` keys.

Out: visual card design and trash-undo polish (UI-2 #2648); the Iris sheet (`irisToolList` gains nothing; E8 retires it); assets, scripts and import on create (MC-13894); permanent delete; any plugin refusal (MC-14640); Undo for create (MC-15451, scope cut, UI-2 #2648).

## Approach and stages (one PR; implementation order)
1. **Limits leaf** (`irisLimits.ts`, `irisLimitsSet.ts`, `database.svelte.ts`). Unchanged from rev 1: `IRIS_PENDING_LIMIT_MIN/MAX/DEFAULT` = 1/10/1; `readIrisPendingDeleteLimit`/`readIrisPendingCreateLimit` through `readLimit` (clamp unless `irisHigherLimitsOn`, never write, MC-14191); setters through `refusalOf`, assign `DBState.db.<key>`, `requestSaveNow()`; two optional `Database` fields documented beside `irisCardLimit`.
2. **Card format** (`irisCards.ts`, stays a leaf). Unchanged: `IRIS_DELETE_TOOL`, `IRIS_CREATE_TOOL`, `IRIS_LIFECYCLE_TOOLS`, both in `IRIS_CARD_TOOLS`; `IrisCardTarget = {k:'character', id} | {k:'new-character'}`; `readTarget` pairs `k` with tool (mismatch reads `unknown`); `decidedItem(pending, decision, at, extra?: {created?: string})` puts `created` in `parts` only for create on `applied`; `partsOf` gives `{}` for delete, `{lore: <seed count>}` for create; `pendingCountOf(conversation, tool)`.
3. **Facts** (`irisCardFacts.ts`): `LIFECYCLE_FP = factsFingerprint({})`.
4. **Lore add values** (`irisListProposal.ts`, rev 2, F2).
   - Export `LORE_VALUE_ARGS = ['comment','keys','secondaryKeys','content','alwaysActive','selective','insertOrder','useRegex']`; `LORE_ARGS` becomes `['op','index','name','before', ...LORE_VALUE_ARGS, 'ref','folder']` (same members, same order, so `readShape`'s message is byte-identical).
   - Export `loreAddValues(change: ParsedLoreChange): {ok:true, values: IrisLoreValues} | {ok:false, problem: string}`, the snapshot add branch's values block and its `couplingProblem ?? parseKeyProblem(key) ?? parseKeyProblem(secondkey)` line moved verbatim. The add branch calls it and maps `problem` through its existing `problem(k, 'add', ...)`. Pure refactor; guarded unedited by `irisListProposal.test.ts` T-S3 and T-S16.
5. **Parse module** (+ `src/ts/iris/irisLifecycleProposal.ts`, dynamic import only; may import `irisListProposal`, `irisDialogue`, `irisProposal` constants).
   - `parseDeleteArgs(args)`: only an optional `id`.
   - `parseCreateArgs(args)`: `name` required, one non-empty line of at most `IRIS_NAME_MAX`; `description`, `greeting` optional, at most `IRIS_MAX_CHARS`; `lorebook` optional array of at most `IRIS_LIST_MAX_CHANGES` (10) objects, own count text. Any other top-level key is refused (`id`, scripts, assets, `lowLevelAccess`, unknown).
   - Seed (rev 2): an entry with any key outside `LORE_VALUE_ARGS` is refused (so `op`, `index`, `name`, `before`, `ref`, `folder` and the misspelt `secondkey`/`insertorder` are refused with one text). Then one call `parseListArgs('globalLore', {changes: seed.map((e) => ({op:'add', ...e}))}, {chaId:'', name:''})` (`id` absent, so `boundCheck` passes: `irisIdNamesTarget` returns true for undefined). Then `loreAddValues` on each parsed change; the first problem refuses the whole call. Result: `{name, desc, firstMessage, lore: IrisLoreValues[]}`.
   - `deleteFactsOf(slot)`: `{name, chats: chats.length, assets: deriveCharacterAssets(slot).l.length}` (E5; `AssetList` is `{v, h, l}`), loading `store2/lists/assetList.ts` dynamically.
   - `TRASH_DAYS = Math.round(TRASH_PURGE_AGE_MS / 86_400_000)`.
6. **Tools** (+ `src/ts/iris/irisLifecycleTools.ts`, a leaf: types, `irisProposalSink`, `irisTarget`, `mcplib` types; never `characters.ts`, `alert.ts`, `irisDialogue`, stores or the database).
   - `CREATE_TOOL` (`additionalProperties:false`; seed item schema uses the `LORE_VALUE_ARGS` names, `additionalProperties:false`); `DELETE_TOOL` `{id?}` ("the open character, or an id from app_list that this conversation may read").
   - `callLifecycleTool(name, args, env)`, `env = {loop, sink, runOwner, deletable}`, where `deletable = owners.deletableLookup(loop)` gives `byId(id)` and `owner(slot)`. Refused when the sink has no `storeLifecycle`.
   - Delete (rev 2, E9): an empty `id` or one naming the run owner takes the run owner only when `deletable.owner(runOwner)` holds; any other `id` goes through `deletable.byId`; otherwise refused. Create: parse, then `storeLifecycle({tool, target:{k:'new-character'}, args})`; success text names the character in one safe line and says nothing has changed.
   - `irisclient.ts`: `hybridIrisTools()` appends both schemas, `HYBRID_TOOL_NAMES` gains both; `callOnAppData` routes them to `callLifecycleTool` (result through the run's redactor); `dispatch` refuses them.
   - `appDataOwner.ts`: `deletableSlot(slot, slots) = listable(slot, slots) && !isHiddenSystemCharacter(slot)` (private allowed, MC-15450; a stub allowed: its card reads `not-resident`). `deletableLookup(loop)`: `byId` finds the slot by `chaId` and accepts it when `admitItem(slot, slots, scopeOf(loop))` is non-null and `deletableSlot` holds; `owner` is `deletableSlot` alone.
   - `toolCapability.ts`: both names join the `internal:iris` `free` rows (I2).
7. **Sink admission** (`irisCardSink.ts`, `irisProposalSink.ts`). Unchanged from rev 1: optional `storeLifecycle?(draft)` returning `'stored'|'refused'|'limit'|'tool-limit'|'size'`; input gains `toolLimits` and `storedByTool`; refusal order aborted/`allowed()` -> `storedPending + held.length >= limit` -> per-tool stored plus run count -> half-budget size; stores `{tool, target, args (JSON copy without id), fp: LIFECYCLE_FP}` in `held`. Rev 2 (advisory taken): the generic sink path refuses an `origin.tool` in `IRIS_LIFECYCLE_TOOLS`, so no lifecycle item can be stored with a `k:'character'` target. `runSendWith` two-line hunk beside the existing `createIrisCardSink` call.
8. **Reader** (`irisCardLive.ts:readIrisCard`). Once the shape is pending, dispatch by `tool` before `holderOf` and before the `license === 'private'` refusal.
   - Create: stored `fp` other than `LIFECYCLE_FP` -> `changed`; failed `parseCreateArgs` -> `unusable`; else `{kind:'live-create', fields, item}`.
   - Delete: same `fp` and parse checks, then `holderOf(id)`: gone or hidden -> `unusable` (private allowed); stub -> `not-resident`; resident -> `{kind:'live-delete', facts: deleteFactsOf(owner), selected, item}`.
   - After the parse awaits, the stored item is compared again as the existing path does (`absent` when it changed). Not cached: "live" means re-read on every read, which `IrisTurnCards` triggers on `version`, `refreshKey` and `selIdState.selId` (E4); a rename made elsewhere shows at the next trigger.
9. **Apply** (`irisCardApply.ts:applyHybridCard`). Once `pending` and `expected` are known, a lifecycle tool goes to a private `applyLifecycle(...)` before `holderOf(pending.target.id)` (section 7 item 7). Existing `applying` key, `utilityRunLive` refusal and `isLive` are reused.
   - **Commit order (rev 2, F1): outcome first, then the library, in one synchronous block.** The block runs `isLive()`, the re-parse and re-classification, then calls the `characters.ts` op with a `commit` callback. The op runs its pure checks and builds what it writes, calls `commit(...)` (which is `decide(..., 'applied', expected, ...)` and returns its `written.ok`), and performs its first library write only when `commit` returned true. When `commit` returns false the result is `{kind:'ignored'}`.
   - **Delete:** classify as in step 8 (`unusable` settles `unusable`; not selected, or stub -> `not-open`, stays pending, MC-14711). `applying.add(key)`; await the dynamic imports of `../characters`, `../libraryUndo` and the parse module (I7). Synchronous block: `isLive()`; re-check selection, holder, parse; `trashCharacterBySlot(slot, commit, {onTrashed: postTrashUndo})`. Its result `'not-trashable'` decides `unusable`, `'not-committed'` gives `ignored`, `'trashed'` gives `decided applied`.
   - **Create:** `applying.add(key)`; await the imports of `../characters`, the parse module and `./irisListPlan`. Synchronous block: `isLive()`; `parseCreateArgs` again (failure decides `unusable`); rows `= lore.map((v) => irisLoreEntryOf(v, uuidv4()))` (E6: built here, so `characters.ts` imports nothing new); `createCharacterFrom({name, desc, firstMessage, lore: rows}, (chaId) => decide(..., 'applied', expected, deps, {created: chaId}))`. A `chaId` result decides `applied`; `null` gives `ignored`.
   - `decide` gains the optional `extra` it passes to `decidedItem`. It already evicts and requests the save once; `applying` is cleared in `finally`.
   - **Why no duplicate and no half-applied card:** `writeIrisCardOutcome` is synchronous (`assign` is a plain rune assignment, conversationStore.ts:323-325) and nothing between the outcome write and the library write yields, so no other tap or peer write can interleave. (a) Refused write (read-only record, `not-expected`, `no-turn`, `newer`): nothing was written to the library; the item stays pending and every further tap is refused the same way, so repeat taps write nothing. (b) Write ok: the item is decided before the library write; a further tap finds no pending item (`pendingOf` null -> `ignored`). (c) Concurrent taps: the `applying` key refuses the second while the first awaits. (d) A throw between the outcome write and the end of the library write leaves a decided item whose character is missing or unchanged (safe direction: never a second character); the create note then names the fallback `scriptUnnamed` (`irisCardNote.ts:nameOf`).
   - Test seam: `HybridCardDeps.lifecycle?: {load?: () => Promise<LifecycleOps>}` for the dispatch and `isLive` rows without the `characters.ts` graph.
10. **`characters.ts`** gains two exports and no import (`isHiddenSystemCharacter`, `markCharacterForSave`, `logChange`, `markBootWrite` are already imported). Neither confirms: the card tap is the confirm.
    - `trashCharacterBySlot(slot, commit: () => boolean, report?)`: `'not-trashable'` unless the slot is in `DBState.db.characters` by identity, not a group, untrashed, its `chaId` in `visibleCharacterIds()`, and the only holder of that `chaId`; then `'not-committed'` when `commit()` returns false; else `trashSlotsNow([slot], [], report)` and `'trashed'`.
    - `createCharacterFrom({name, desc, firstMessage, lore}, commit: (chaId: string) => boolean): string | null`: `createBlankChar()` (draws the `chaId`, characters.ts:1192), set the three fields and `globalLore = lore`; `commit(draft.chaId)` false -> `null`, nothing pushed; else `markBootWrite()` (as `duplicateCharacter` does), push, `checkCharOrder()` (top-level end), `markCharacterForSave(chaId)`, `logChange(chaId, 'new')`; returns the `chaId`. Never selects; no assets, scripts or import; the only `triggerscript` is `createBlankChar`'s template.
    - `irisListPlan.ts:irisLoreEntryOf(values, id)`: the entry literal of `irisLoreAdd` factored out (container argument kept there), identical behaviour.
11. **Notes and outcome text** (`irisCardNote.ts:irisCardOutcomeText`). Unchanged: dispatch by tool before `nameOf(item.target.id)`; delete `applied` -> `noteDeleted{name}` (live name), `discarded` -> `noteDeleteDiscarded{name}`; create `applied` -> `noteCreated{name: nameOf(parts.created)}`, `discarded` -> `noteCreateDiscarded`; `stale`/`failed`/`unusable` -> `proposalFailed`.
12. **I9 for the two keys.** Unchanged, additive hunks beside the Iris-limit lines: `settingsFields.ts` (`IRIS_FIELDS`, typed map `num`); `backuplocal.ts` (`.bin` deletes, `irisLimitsLeftOut`); `binLeaveOut.ts` (doc comment only); `storeImport.ts` (`pageIrisLimits`, destructure, stream and whole requests); `importTree.ts` (`ImportRequest`, both `Pick`s, overlay delete-then-set); `importStream.ts` (`StreamPrepareRequest` `Pick`).
13. **UI (minimal).** Unchanged: + `IrisLifecycleCard.svelte` (`live-delete`: title, counts, restore days, Apply, Discard, and the `hybridCardOpenToApply` line with Open chip when not selected; `live-create`: title, description, greeting, seed count as Svelte text only); `IrisTurnCards.svelte` reads `holderOf` only for character targets and keys lifecycle rows by `kind:n`; two inputs in `IrisLimitsSetting.svelte` (`iris-delete-limit-input`, `iris-create-limit-input`); theme tokens only; data-part `utility-iris-card-lifecycle`, no `areaParts` registration.

## Expected files
Edited: `src/ts/iris/`: `irisLimits.ts`, `irisLimitsSet.ts`, `irisCardFacts.ts`, `irisCardSink.ts`, `irisProposalSink.ts`, `irisCardLive.ts`, `irisCardApply.ts`, `irisListPlan.ts` (pure factor), `irisListProposal.ts` (rev 2: `LORE_VALUE_ARGS`, `loreAddValues`, pure factor); `src/ts/process/mcp/`: `irisclient.ts`, `toolCapability.ts`, `appdata/appDataOwner.ts`; `src/ts/process/utility/`: `conversations/irisCards.ts`, `conversations/irisCardNote.ts`, `utilityConversation.svelte.ts` (sink call); `src/ts/characters.ts`, `src/ts/storage/database.svelte.ts`; `src/ts/drive/`: `rtb/settingsFields.ts`, `backuplocal.ts`, `binLeaveOut.ts` (comment), `storeImport.ts`; `src/ts/storage/store2/legacy/`: `importTree.ts`, `importStream.ts`; `src/lib/Utility/IrisTurnCards.svelte`, `src/lib/Setting/Pages/IrisLimitsSetting.svelte`; `src/lang/*` (8).

New: `src/ts/iris/irisLifecycleProposal.ts`, `src/ts/iris/irisLifecycleTools.ts`, `src/lib/Utility/IrisLifecycleCard.svelte`, tests below.

Unchanged by design: `irisTarget.ts`, `irisProposal.ts`, `irisReview.svelte.ts`, `trashOrigin.ts`, `libraryUndo.ts`, `assetList.ts`, `trashPurge.ts`, `advertisedFor.ts`, `conversationStore.ts` (rev 2: the outcome writer is reused as the commit authority, not duplicated as a predicate).

Serialize-on-merge: E7 (#2646) on `storeImport.ts`, `importTree.ts`, `importStream.ts`, `settingsFields.ts`, `backuplocal.ts` (later PR rebases); E9 (#2644) on the `runSendWith` hunk (its `appDataRun.ts` grants widen `scopeOf`, hence the delete scope); `src/lang/*` every stage.

## Invariants and compatibility
- **I1:** the tools only store a card. Library writes happen only in `trashCharacterBySlot` and `createCharacterFrom`, reached only from `applyHybridCard` after a tap, and only after the tap's outcome write returned ok (rev 2).
- **I2:** two new `free` rows, nothing else. **I3:** advertised only through `hybridIrisTools` under `propose`. **I4:** no plugin refusal (MC-14640).
- **I5:** both are items of the existing `v:1` member; pre-E5 builds read them `unknown` and carry them byte-equal (D-1); a mismatched `k` reads `unknown`; the generic sink never stores a lifecycle tool.
- **I6, dirty tracking:** delete reuses `trashSlotsNow` (`trashTime`, `recordTrashOrigins`, `checkCharOrder`, `markCharacterForSave`, `logChanges('trash')`). Create: synchronous `markCharacterForSave` (the identity effect also tracks the push once it flushes, REOPENED in rev 1), `checkCharOrder`, `logChange`, `markBootWrite`. The conversation is written through `writeIrisCardOutcome` (`assign`), before the library write (rev 2). Root keys are tracked by the generic top-level effect.
- **I7, node-safe loads:** `irisCards.ts`, `irisCardSink.ts`, `irisLimits.ts`, `irisCardFacts.ts`, `irisLifecycleTools.ts` stay leaves; `characters.ts`, `libraryUndo.ts`, `assetList.ts`, `irisListPlan.ts` and `irisLifecycleProposal.ts` load only dynamically from `irisCardApply.ts` and the reader. N1 guards the static MCP graph; E5-T21 guards `irisCardApply.ts` itself (E3).
- **I8:** 10 new and 4 reworded keys in 8 locales; translator writes the 7 non-English (MC-058).
- **I9:** step 12; `.bin` export deletes the keys under the existing `irisLimits` kind and warning; `.bin` import keeps the page's values; full `.rtb` and store2 carry them.
- **I10:** proposed name, description, greeting, lore text and live names render only as Svelte text.
- **I11 (rev 2):** the create seed is accepted only if the lorebook add path would accept the same entry (same parse, same `loreAddValues`).
- **MC-350 / MC-175:** created or trashed characters keep upstream's shape, no new field (T7). A stored limit above 10 or junk travels verbatim and is read clamped.

## Acceptance scenarios
- **A1:** delete proposed, character opened, card applied: trashed with origin recorded, Undo restores folder and position, chats and assets stay.
- **A2:** delete refused at propose, or settles `unusable`, for out-of-scope, twin (also as the run owner), trashed, hidden or group targets; a private target is accepted on both paths (MC-15450).
- **A3:** delete of a character that is not open answers `not-open` with the Open chip; a stub reads `not-resident`.
- **A4:** applied create: new character at the top-level end, unselected, marked, logged; nothing outside the field set and the validated seed.
- **A5:** pending deletes and creates default to 1 each, up to 10 only with the toggle; they count stored plus this run's cards, and each also counts toward the card limit.
- **A6:** decided items carry `parts`, with `created` for an applied create; the next `[Note]` names the character.
- **A7:** root keys survive store2 reload and settings-only `.rtb`, are left out of `.bin` behind the existing warning, and kept by `.bin` import.
- **A8 (rev 2, F1):** in a conversation whose outcome write is refused (read-only record), Apply on a create or delete card changes no character, however often tapped; in a writable one, repeated or concurrent taps create exactly one character.
- **A9 (rev 2, F2):** a seed the lorebook add path refuses (regex with selective or always active, uncompilable regex key, comma in a plain key, misplaced separators) is refused at propose, and a forged stored one reads `unusable` and creates nothing.

## Required tests
"mutant-only" = the module or export is absent on the base, so the named mutant is the red evidence. "DESIGNED, NOT DEMONSTRATED" = base failure is a claim until the coder runs the row on 00b360957 and records the failing assertion. Read-only fixtures follow the precedent `irisCardsCompat.test.ts` (`record.mode: 'future'` on a conversation built by the store's own writers); no newer-build producer exists to build it otherwise (MC-329 note).

| id | scenario | class | pre-fix base and expected failure | fixture / file |
|---|---|---|---|---|
| E5-T1 | delete Apply on the open character: trashed, `trashOrigins` folder recorded, deselected, Undo posted; Undo restores folder and position; `chats` intact | R | mutant-only (tool absent) | real `characters.ts` under the mock set of `characters.trashUndo.svelte.test.ts`; order with a folder; + `src/ts/iris/tests/irisLifecycleApply.svelte.test.ts` |
| E5-T2 | after apply plus store2 save and reload: `trashTime`, `trashOrigins`, `characterOrder` persist; a created character and its order entry persist | C (encode guard, E8) | trash fields pass on base through `trashOriginsCarry.test.ts`; the create half is reached only through the new apply. Encodes the whole database, so it kills no dirty-mark mutant | codec harness (`encodeWith`, `assembleDatabase`) |
| E5-T3 | trashed character's assets survive a GC sweep | C | passes on base (`sweepParityFixture.ts` `cha-trashed`) | `sweepParityGuard.test.ts`, unedited |
| E5-T4 | delete with out-of-scope id, twin `chaId`, already-trashed, or group slot (E2); and a twin run owner with empty `id` (E9): propose refused; a forged stored card reads `unusable`; `trashCharacterBySlot` returns `'not-trashable'` and calls no `commit` | R | mutant-only | `irisClient.test.ts` with `registerAppDataRun`; `irisCardLive.test.ts` |
| E5-T5 | create Apply: top-level end of `characterOrder`; `selectedCharID` unchanged; tracker holds the `chaId` synchronously (no effect flush); `logChange(...,'new')`; `globalLore` equals `irisLoreEntryOf` rows; `triggerscript` equals `createBlankChar()`'s; no `additionalAssets`/`emotionImages` | R | mutant-only | installed tracker, no `registerDbChangeEffects`; `irisLifecycleApply.svelte.test.ts` |
| E5-T6 | pending-delete limit: with 1 stored, a second is refused (`tool-limit`). Limit stored 5: toggle off reads 1; toggle on reads 5, and with 4 stored one more delete is accepted while the sixth is refused (`tool-limit`) (E10); 11 clamps to 10; the setter refuses 11, 0, and 2 without the toggle | R | mutant-only (readers, setters absent) | `irisCardSink.test.ts`, `irisLimits.test.ts` |
| E5-T6b | card limit 3 with 3 field cards pending: a delete is refused (`limit`) though its tool limit is free | R | mutant-only | `irisCardSink.test.ts` |
| E5-T7 | `.bin` round trip of a created and of a trashed character equals upstream's shape | C | passes before and after (base fixture: `createBlankChar` plus the same fields) | `.bin` from the real exporter (MC-329) |
| E5-T8 | page holds both limits; importing a real-exporter `.bin` keeps both, whole and streamed arms | R | DESIGNED, NOT DEMONSTRATED: base replaces the root, so `irisPendingDeleteLimit` reads `undefined` instead of 5 | extend `binImportIrisLimits.svelte.test.ts` |
| E5-T8b | `.bin` export: both keys absent from the file; leave-out summary lists `irisLimits` when only a new key is set | R | DESIGNED, NOT DEMONSTRATED: base keeps the key, `irisLimitsLeftOut` false | extend `binExportIrisLimits.svelte.test.ts` |
| E5-T8c | settings-only `.rtb` carries both; store2 reload carries junk verbatim; setter marks the page dirty | R / C | R DESIGNED, NOT DEMONSTRATED (base leaves them out of `SETTINGS_FIELDS`); store2 carry is C, passes on base | extend `rtbSettingsIrisLimits.test.ts`, `irisLimitsPersist.svelte.test.ts` |
| E5-T9 | delete of a hidden (`§playground`/`§temp`) character: propose refused (both paths); forged card reads `unusable`; `trashCharacterBySlot` gives `'not-trashable'` | R | mutant-only | hidden slot fixture |
| E5-T10 | pending-create limit 1: a second is refused; once the first is applied a new one is stored; one stored in an earlier turn blocks (per conversation) | R | mutant-only | `irisCardSink.test.ts`; `hybridAppDataRun.svelte.test.ts` |
| E5-T11 | pending create survives store2 round trip, reads `live` with nothing selected, applies; decided item has `parts.created`; next request carries `[Note] Created <name>` | R | mutant-only | store2 round trip; `hybridAppDataRun` request capture |
| E5-T12 | delete for a resident, not selected character: `not-open`, pending; after Open, Apply trashes. Stub reads `not-resident`, Apply `not-open`, nothing trashed | R | mutant-only | `coldStubFixture.ts`; `irisCardApply.svelte.test.ts` |
| E5-T13 | opted-in saved run advertises both tools; readOnly, unsaved and sheet runs do not; capability rows read `free` | R | DESIGNED, NOT DEMONSTRATED: base lacks both names; base `capabilityOf` gives `unknown` | `advertisedForAppData.test.ts`, `toolCapability.test.ts` |
| E5-T14 | stored create `args` with an extra `triggerscript`: `unusable`, Apply creates nothing; stored `fp` other than `LIFECYCLE_FP`: `changed`; delete item with `k:'new-character'`: `unknown`; the generic sink given `origin.tool` = a lifecycle tool stores nothing | R | mutant-only | hand-built items through codec frames as `irisCardsCompat.test.ts` builds them; `irisCardSink.test.ts` |
| E5-T15 | delete facts are re-read: after a rename and a new chat following the propose, bumping `refreshKey` shows the new name and count (E4) | R | mutant-only | jsdom `IrisTurnCards.svelte.test.ts` |
| E5-T16 | a run starts, or the selection changes, while the deferred `lifecycle.load` is pending: nothing written, card pending | R | mutant-only | deferred `deps.lifecycle.load` |
| E5-T17 | proposed `<img onerror>` in name or description renders no element; Apply, Discard, Open chip work; settings rows refuse 11, and 2 without the toggle, with existing texts | R / C | C for I10; rest mutant-only | `// @vitest-environment jsdom`; `IrisTurnCards.svelte.test.ts`, `IrisLimitsSetting.svelte.test.ts` |
| E5-T18 (F1) | (a) read-only record holding a pending create: two Apply taps give `ignored`, `DBState.db.characters.length` unchanged, `characterOrder` unchanged, item pending. (b) same for a pending delete of the open character: `trashTime` stays undefined, no Undo posted. (c) writable record: tap, await, tap again: exactly one new character, item decided with `parts.created` equal to its `chaId`. (d) two taps started before either resolves: one character | R | mutant-only (tool absent); the character-first order is mutant M-F1a and must turn (a) red | `irisLifecycleApply.svelte.test.ts`; record built by the store writers, then `record.mode: 'future'` |
| E5-T19 (F2) | propose create with seed `{useRegex:true, selective:true}`, `{useRegex:true, alwaysActive:true}`, `{useRegex:true, keys:['/(/']}`, `{useRegex:true, secondaryKeys:['/(/']}`, `{keys:['a,b']}`, `{secondkey:'x'}`, `{folder:null}`: each refused with the add path's text; `{secondaryKeys:['x'], insertOrder:5}` accepted and applied as `secondkey:'x'`, `insertorder:5`. A forged stored create holding the regex+selective seed reads `unusable`; Apply decides `unusable` and creates nothing | R | mutant-only | `irisLifecycleProposal.test.ts` (+), `irisCardLive.test.ts`, `irisLifecycleApply.svelte.test.ts` |
| E5-T20 (E1) | private (`license:'private'`), resident, selected target: propose stored through the run-owner path and through `deletable.byId` with an in-scope id; card reads `live-delete`; Apply trashes | R | mutant-only (base reader refuses private before any dispatch, irisCardLive.ts:177-179) | `irisClient.test.ts`, `irisCardLive.test.ts`, `irisLifecycleApply.svelte.test.ts` |
| E5-T21 (E3) | `vi.mock('src/ts/characters')` factory counter: 0 after importing `irisCardApply.ts` and after a field-card Discard; 1 only after a lifecycle Apply with the default `load` | R | mutant-only | + `src/ts/iris/tests/irisCardApplyLoad.test.ts` |
| N1 | node load: `irisclient.ts` (and `advertisedFor`) loads in `// @vitest-environment node`, `hybridIrisTools()` lists both tools; `vi.mock` counters on `src/ts/characters` and `src/ts/alert` stay 0; the four existing NodeLoad suites stay green | C | guard passing before; tool-listing part R, mutant-only | + `src/ts/process/mcp/tests/irisLifecycleNodeLoad.test.ts` |
| G1 | `irisListProposal.test.ts` T-S3 and T-S16, unedited, after the `loreAddValues` factor | C | pass before and after | existing |
| D-1 | on base, a member holding a create and a delete item goes through an outcome write on a sibling: both carried byte-equal (MC-350) | D | run once on 00b360957, recorded | hand-built member |
| TP | themePack targeted run (`stateAttributes`, `overlayVocabulary`, escape census) | C | passes before; must pass after | existing |
| L | `localeParity` | C | passes after the translator | existing |

## Mutants to kill
Design list (section 9), with killing rows: trash without the re-resolve (T4); skip `markCharacterForSave` on create (T5 only, synchronous tracker assertion; E8); count creates per run (T10); count applied creates (T10); ignore the opt-in above the default (T6); upper bound 3 (T6); drop the key from `pageIrisLimits` (T8); re-resolve without `visibleCharacterIds` (T9); store a create as `k:'character'` with an empty id, or classify the target before the tool dispatch (T11 reads `unusable`); drop `created` (T11).

Added:
- **M-F1a** `createCharacterFrom` pushes before calling `commit` (character-first order) (T18a);
- **M-F1b** `createCharacterFrom` ignores `commit`'s false and pushes anyway (T18a);
- **M-F1c** `trashCharacterBySlot` trashes before calling `commit`, or ignores its false (T18b);
- **M-F1d** `applyLifecycle` passes a `commit` that returns true without writing the outcome (T18c: second tap makes a second character);
- **M-F2a** `parseCreateArgs` skips `loreAddValues` (T19);
- **M-F2b** `loreAddValues` drops the `secondkey` `parseKeyProblem` (T19 `secondaryKeys:['/(/']`; the add branch shares it);
- **M-F2c** seed key check allows the structural names (`folder`) (T19);
- lifecycle cards not counted toward `irisCardLimit` (T6b);
- apply a delete when not selected (T12); accept a stub at apply (T12);
- drop a name from `HYBRID_TOOL_NAMES` or `hybridIrisTools` (T13); omit a capability row (T13);
- skip the `LIFECYCLE_FP` compare (T14); apply a create from stored args without parsing again (T14); `readTarget` accepts `k:'new-character'` for delete (T14); generic sink admits a lifecycle tool (T14);
- select the created character, or `unshift` it (T5);
- no `postTrashUndo` (T1);
- keep the keys in the `.bin` (T8b); `irisLimitsLeftOut` ignores them (T8b); keys out of `IRIS_FIELDS` (T8c);
- cache lifecycle reads by item content like `live` results (T15, E4);
- drop the synchronous re-check after the imports (T16);
- turning the toggle off does not clamp (T6);
- render proposed text through `{@html}` (T17);
- `trashCharacterBySlot` drops the group check (T4, E2);
- run owner checked for hidden only, not `listable` (T4 twin owner, E9);
- private refusal still runs before the lifecycle dispatch (T20, E1);
- static `import` of `characters.ts` in `irisLifecycleTools.ts` (N1); static `import` of `characters.ts` in `irisCardApply.ts` (T21, E3).

Argued equivalent, for Gate 2: dropping the `delete database.<key>` lines in `applyImportOverlay` (a `.bin` never carries these keys; no older exporter wrote them).

## Risks and trade-offs
- **R1 (rev 2):** with outcome first, a stop after the outcome reaches storage but before the character does leaves one of these states (Gate 1 r2 E3, Gate 2 G2-E1, checked against source):
  - create: a decided item with no character (a throw in `characters.ts:createCharacterFrom` after `commit` returned true; `applyLifecycle` catches it as `ignored`); no duplicate; the note names the `scriptUnnamed` fallback;
  - delete: a decided `applied` item with the character still in the library (a throw in `trashSlotsNow` after `commit`); the person can trash it by hand;
  - delete: the character trashed on disk while its card is still pending (a save pass that began before the tap); after reload the card reads `unusable`, and Apply or Discard settles it `unusable` (the safe direction).
  None of these duplicates a character or loses data. D-1 (`irisLifecycleCodec.test.ts`) passes on base 00b360957, run by the Gate 2 opus-reviewer (gate/g2-opus.md, Evidence X4).
- **R2:** after Undo, the decided delete still reads `applied` and its `[Note]` says it was trashed. Not taken: the reviewer's live `trashTime` check needs a new string and wording; trash-undo polish is UI-2 #2648.
- **R3:** a stub's delete card shows no counts until opened; counts are visible before Apply, which needs the character open.
- **R4:** minimal card look until UI-2. **R5:** E7 textual conflicts; later PR rebases. **R6:** `irisLoreEntryOf` and `loreAddValues` are pure refactors guarded unedited (`irisListPlan.test.ts` add rows; G1).
- **R7 (rev 2):** in a read-only conversation, Apply on any card (field or lifecycle) silently does nothing, as E3b does today; the card does not say why. Unchanged existing behaviour.
- **R8:** manual trash warns `removeCharacterWhileWorking` when `hasWorkIn`; the delete card does not (advisory not taken; `trashSlotsNow` stops the work as manual trash does). Copy terminology ("Deletes waiting at once" vs "Move ... to the trash") left to the Gate 2 copy review.

## Premises
- REOPENED (rev 2): `writeIrisCardOutcome` refuses a read-only record (conversationStore.ts:576) and is synchronous; `assign` is a plain `DBState.db.utilityConversations` assignment (323-325); `decide` drops a failed write and returns false (irisCardApply.ts:48-55); `isLive` checks key, run and stored JSON only (98).
- REOPENED (rev 2): `createBlankChar` draws `chaId` (characters.ts:1192) with no DB write; `createNewCharacter` pushes, orders, logs, no mark (46-52); `duplicateCharacter` calls `markBootWrite` then marks (77-80); `trashSlotsNow` order and `trashImportedCharacters` wrapper (1705-1750).
- REOPENED (rev 2): `LORE_ARGS` names (irisListProposal.ts:178); `parseListArgs` leaves couplings to the snapshot (391-394); the add branch builds values and runs `couplingProblem ?? parseKeyProblem ?? parseKeyProblem` (661-668); `irisIdNamesTarget` accepts an absent id (irisTarget.ts:69-74); T-S3 and T-S16 cover the add and change checks.
- REOPENED (rev 2): `readIrisCard` refuses `license === 'private'` after `holderOf` (irisCardLive.ts:177-179) and re-compares the stored item after awaits (191); `IrisTurnCards` re-reads on `version`, `refreshKey`, `selId`; `listable` refuses group, trashed, twin (appDataAdmit.ts:112-117); `resolveIrisTargetCharacter` refuses only groups (irisTarget.ts:55-66); `decidedItem` drops `args` (irisCards.ts:212-223); `nameOf` falls back to `scriptUnnamed` (irisCardNote.ts:73-76); `irisListPlan.ts` statically imports the Studio graph; `assistantReadsAppDataHelp` at en.ts:6878; generic sink admits any `IRIS_CARD_TOOLS` tool (irisCardSink.ts:53).
- REOPENED (rev 1, not re-read): `readLimit` clamp; the I9 sites; `visibleCharacterIds` leaves out hidden characters; `postTrashUndo`; `TRASH_PURGE_AGE_MS` 30 days; `stubFromEntry` holds no assets; identity effect tracks a push; `readTarget` accepts only `k:'character'`; static graph `utilityConversation` -> `turnScope` -> `advertisedFor` -> `irisclient`; vitest default happy-dom.
- INHERITED: dirty dependencies of `trashOrigins` and `characterOrder` (design 9(c)); asset lists apply no `trashTime` filter; E3b reader/apply/outcome contracts; SIZING 7.4 failure scenarios (not in this brief's files).

## Open items
- **Product questions:** none new. PQ-1 answered (MC-15450, product ruling: private may be trashed); PQ-2 answered (MC-15451, scope cut: no create Undo, UI-2 #2648). The read-only silent Apply (R7) is existing E3b behaviour, not a new choice.
- **Design choices for Gate 1:** create `name` required; pending-limit minimum 1; a stub is a valid delete target at propose; lifecycle reads not cached; outcome-first commit for both lifecycle tools (rev 2).
- **Locale keys** (`language.iris` unless top-level; English per `ui-copy.md`). New: top-level `settingsShellInputIrisDeleteLimit` "Deletes waiting at once"; top-level `settingsShellInputIrisCreateLimit` "New characters waiting at once"; `hybridCardDeleteTitle` "Move {name} to the trash"; `hybridCardDeleteCounts` "Chats: {chats}, assets: {assets}"; `hybridCardDeleteRestore` "Restorable from the trash for {days} days"; `hybridCardCreateTitle` "New character: {name}"; `noteDeleted` "Moved {name} to the trash"; `noteCreated` "Created {name}"; `noteDeleteDiscarded` "Discarded the suggestion to move {name} to the trash"; `noteCreateDiscarded` "Discarded the suggestion to create a character". Reused: `hybridPartsLore`, `proposalApply`, `proposalDiscard`.
- **Reworded keys** (8 locales): `settingsShellInputIrisLimitsHint` "The most tool rounds Iris may use for one reply, and the most suggestions, deletes and new characters that can wait for your decision at once in one Iris chat or assistant chat. The defaults are 25, 3, 1 and 1."; `settingsShellInputIrisHigherLimitsHint` and help `irisHigherLimits` "Allows more than 25 tool rounds, 3 waiting suggestions, or 1 waiting delete or new character. Replies can take longer and send more requests to your model, which costs more. Turning this off returns to the defaults and keeps the numbers you saved."; `assistantReadsAppDataHelp`: its **third** sentence (E7) becomes "It can also suggest changes to the open character, a new character, or moving a character to the trash; you apply each one yourself."
- **Placement:** the Orchestrator copies this file to `Agents/stages/2643/PLAN.md`.
- **Size:** about 40 KB, above the brief's 15-20 KB: rev 1 was already 35 KB, and the brief asks to keep every part the reviewer did not challenge. Unchanged steps are condensed; nothing unchallenged was dropped.
- **Artifacts:** this file only (`C:\Users\yor42\AppData\Local\Temp\risu-irise5\PLAN-r2.md`). No source edit, no git write. Reads at worktree HEAD 00b360957; worktree untracked `Agents/mc/irise5.md` and `Agents/stages/2643/` only.

## Finding dispositions
| finding | disposition | where |
|---|---|---|
| F1 create character-first order, unbounded repeat creates | ADDRESSED (closure (b), extended to delete): outcome first through a `commit` callback; library write only on ok | Summary; step 9 commit order and "why no duplicate"; step 10; I1, I6; A8; E5-T18; M-F1a..d; R1 |
| F2 seed skips coupling/key checks; field names | ADDRESSED: `LORE_VALUE_ARGS` names, `parseListArgs` plus `loreAddValues` factored from the add branch (no parallel validator) | steps 4, 5, 6 schema; I11; A9; E5-T19, G1; M-F2a..c |
| E1 private-target row missing | ADDRESSED | step 8 dispatch before the private refusal; E5-T20; mutant |
| E2 group refusal row | ADDRESSED | E5-T4; mutant |
| E3 N1 cannot kill static import in `irisCardApply.ts` | ADDRESSED: reassigned to a factory counter | I7; E5-T21; mutant list |
| E4 T15 mutant vacuous; trigger | ADDRESSED: mutant is "cache lifecycle reads"; re-read on `refreshKey`/`version`/`selId` stated | step 8; E5-T15; mutant |
| E5 `.length` on `AssetList` | ADDRESSED: `.l.length` | step 5 |
| E6 `characters.ts` and `irisLoreEntryOf` | ADDRESSED: rows built in `applyLifecycle`, passed as `lore` | steps 9, 10 |
| E7 sentence number | ADDRESSED: third sentence | Open items |
| E8 T2 class and kill claim | ADDRESSED: T2 is C (encode guard); T5 alone kills the mark mutant | E5-T2; mutant list |
| E9 run-owner full predicate | ADDRESSED: `deletableSlot` (listable and not hidden) on both paths | step 6; A2; E5-T4; mutant |
| E10 T6 wording | ADDRESSED | E5-T6 |
| Advisory R1 [U] | ADDRESSED: crash states listed from source (Gate 1 r2 E3, Gate 2 G2-E1) | R1 |
| Advisory R2 live `trashTime` note | NOT TAKEN (new string; UI-2 #2648) | R2 |
| Advisory generic sink exclusion | TAKEN | step 7; I5; E5-T14; mutant |
| Advisory busy warning; terminology | NOT TAKEN; terminology to Gate 2 copy review | R8 |
