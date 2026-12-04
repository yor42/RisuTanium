STATUS: PLAN READY

# #199 (CHORE-325) Update an installed card from a file: Tier 2 plan, rev 5.2 (designer-4)

Rev 5 (2026-12-04) answers G1-OPUS-3 ([REJECT] N4, E7, E8), G1-ADV-3 (E1, E2) and ADVISOR-1 (binding): projection kept; one **installed shape** used by every comparison. Rev 5.1 applies the newGenData arbitration (RULINGS.md last line). Rev 5.2 applies the Gate 1 round 4 editorial items (G1-OPUS-4, G1-ADV-4); no behaviour or requirement changed. Snapshot f2cfc3b89 (worktree `.claude/worktrees/199-plan`, read only). CC = `src/ts/characterCards.ts`, CH = `src/ts/characters.ts`, NZ = `src/ts/storage/store2/codec/normalize.ts`.

## Summary
- Stage 1 (no UI): reader honours `returnCharacter` on every card route with a **carriage**; new `src/ts/cardUpdate.ts`: carriage table, `installedShape`, pure `projectUpdate`, summary, synchronous guarded apply and Restore.
- `installedShape(c) = toPlainJson(characterFormatUpdate(toPlainJson({...c, chats: []})))`: real CH normaliser on a detached copy, then the codec's JSON shape. Incoming shaped once after the read, live at each comparison; "changed", `noChange` and `editedSince` compare shapes with `sameJsonValue` (NZ:99); the apply writes shaped values, a fixed point of the next open.
- Not carried: old-format `postHistoryInstructions`; `newGenData` unless the card's `risuai` holds it (rulings). `pngExif` only with an effective image (E8). M42 killed on a plain-object DBState (E7).
- Stage 2: hold-menu entry, read with no import result, preview sheet (MC-7353/7355), Restore toast, en.ts + 7 locales.
- Every reproducer is DESIGNED, NOT DEMONSTRATED; a scratch diagnostic confirmed the fixed point (Premises).

## Requirements and scope
In scope: manual target from the Home hold menu, one card file; offered sections ticked by default; lore, regex, triggers flagged "may contain your additions"; card-only Trash snapshot + Restore toast; refused: stub, group (entry hidden), trashed or gone target, own work, listing-group work, open restore. Characters only; no new persisted key.

Never written (ruling 7): chaId, chats (fmIndex, localLore, bindedPersona, supa/hypa), notes, ChroMemory, chatFolders, chatPage, order, group membership, `modules`, TTS (ttsMode, ttsSpeech, voices, hfTTS, vits), trashTime, lastInteraction, scriptstate, realmId, imported, `private` (MC-7352), top-level and `extentions.` `risutanium_*`, backgroundCSS, translatorNote, depth_prompt, supaMemory, `postHistoryInstructions`, firstMsgIndex except the clamp.

Out of scope: auto-match, provenance, modules, 3-way merge, Realm, Studio entry or history (MC-7353, O2).

**Carriage**: `{format:'v2'|'v3'|'old', risuExt, v3Assets, module, genData}`; `risuExt = !!data.extensions?.risuai`, `genData = risuExt && !!data.extensions.risuai.newGenData` (truthy, as the normaliser's `!newGenData` guard, CH:1056), both read before the charx merge (CC:459-460). Codes: S any spec, O old/tavern, V3, R `risuExt`, M module, A (v2 ? R : `v3Assets`), I built `image` is a non-empty string, N `genData`. Builders CC:1586-1750, :1771-1848, :1373-1413.

| section | field: carried when | flag |
|---|---|---|
| name | name: S,O; nickname: V3 | |
| core | desc, personality, scenario: S,O | |
| prompts | systemPrompt: S,O; replaceGlobalNote: S | |
| greetings | firstMessage: S,O; alternateGreetings: S; group_only_greetings: V3; clamp `firstMsgIndex` | |
| examples | exampleMessage: S,O | |
| creator | creatorNotes, creator, tags: S,O; characterVersion, additionalData: S; creation/modification_date: V3; source: V3 or R; license: R | |
| lore | globalLore, loreSettings, loreExt: S,O; lorePlus: R | yes |
| regex | customscript: R or M | yes |
| triggers | triggerscript + lowLevelAccess together: R or M | yes |
| look | image: I; `extentions.pngExif` with an effective image; emotionImages, additionalAssets: A; ccAssets: v3Assets; viewScreen, largePortrait, inlayViewScreen, backgroundHTML, hideChatIcon, prebuiltAsset*: R | |
| advanced | newGenData: N; bias, utilityBot, sdData, defaultVariables, additionalText, customModuleToggle, moduleNamespace, onboarding, `extentions` keys (merge): R | |

**Installed shape** (the only equality domain):
1. `toPlainJson({...c, chats: []})` (NZ:35): detached plain copy without chats; reads a `$state` proxy through its traps.
2. `characterFormatUpdate(copy)` (CH:978-1100), imported from CH, never re-implemented; on an object it writes no slot (CH:981, :1086-1088). Relevant effects: lore `bookVersion` and `content` rewrite (loreEntryMigration.ts:8-22), `backgroundHTML ??= ''` (CH:1052), `newGenData` fill (CH:1056-1058), nullish defaults (CH:1010-1037, :1043; characterDefaults.ts:21-47), `postHistoryInstructions` moved into the copy's synthetic chat and nulled (CH:1038-1042).
3. `toPlainJson` again (undefined properties vanish as after a reload, NZ:11, :49-52, :83-88).
- Impurity touches no compared field: `uuidv4` in chats/missing chaId (CH:990, :1007, :1093); `creation_date ??= Date.now()` (CH:1054) is compared only under V3, where the builder sets it (CC:1846), and the live side takes `Date.now()` only when it lacks a date a v3 card supplies (a real difference); `lastInteraction` needs `updateInteraction` (CH:1083), never passed. Without N the incoming copy's filled `newGenData` is never projected.
- A throw (bigint/cycle, NZ:54/:68-70; lore `content` not a string) is refusal `unreadable`, before any write.
- Idempotent (nullish fills, early return at `bookVersion >= 2`, `!newGenData` guard): T29.

**`projectUpdate(target, incomingShape, carriage, sections, clone)`** computes `liveShape = installedShape(target)` once.
- One entry `[field]` per carried field of each given section: `after = {had: Object.hasOwn(incomingShape, f), value}` (plain); `before = {had, value: clone(raw live)}`, `had:false` for absent or `undefined` (Restore writes it back); `shaped` = `liveShape` at the path.
- **Effective** = `!sameStored(shaped, after)`; `sameStored(a,b) = a.had === b.had && (!a.had || sameJsonValue(a.value, b.value))`, plain values only; array order counts, key order does not (MC-7353 reading, G1-ADV-3 agreed).
- Binding: triggers yields both `triggerscript` and `lowLevelAccess`.
- Pairing (E8): look given, I holds and the `image` entry effective: a `['extentions','pngExif']` entry, `after` = card `pngExif` or `had:false`; otherwise none, so an identical portrait keeps the classic picker's `pngExif` (CH:246-253). `ccAssets` changes only under `v3Assets`.
- Merge: `['extentions', k]` per k in both shapes' `extentions` keys minus `risutanium_*` and `pngExif`; a stale live card key (`moduleNoneImage`, modules.ts:96-97) is dropped.
- Parent: `parent:{had,value}` when live `extentions` is absent or not a plain object; apply creates `{}` (studioSetters.ts:760-762); Restore puts it back.
- Clamp: `alternateGreetings` projected and `liveShape.firstMsgIndex` ≥ the `after` length gives entry `['firstMsgIndex']`, `after = -1`; chat fmIndex untouched (firstMessage.ts:5-14). Stale index: G1-ADV-3 E2, known limitation (MC-011).

Rules: a section is offered when one field is carried, else disabled with a reason. `summarizeUpdate`: per section changed, counts, "will remove N"; overall `anyChange`, `nameMismatch`, `versionOld/New` (`'undefined'` (CC:1800) or `''` shows "no version"), `greetingsChanged`, `imageNew` only under I. Charx module lore/regex/triggers arrive through those sections; the module is never installed (MC-7354). A bookless spec card projects `globalLore: []`, `loreSettings`/`loreExt` absent (CC:1553-1555): "will remove N", ticked.

## Approach and stages
**Stage 1 (PR 1, no UI)**
1. Reader (CLOSED): `returnCharacter` on JSON spec/old, YAML, PNG spec/tavern (CC:319, :338-341, :358-361, :995-1003) returns `{kind:'imported', index:null, character, carriage}`, no slot; charx (:474-484), byaf (:640-650) gain `carriage`; `carriage?` on `ImportOutcome` (importBatch.ts:26); CC exports `cardCarriage(card, module)`. Assets behind `beforeWrite`; low-level prompt kept; statistics as an ordinary import (MC-7353 Q9 reading in `Agents/mc/199.md` and PR body). Stale comment CC:270 updated.
2. `cardUpdate.ts`: `CARD_UPDATE_SECTIONS`, `installedShape`, `shapeIncoming(character)` (shape or `unreadable`, called once by the flow), `projectUpdate`, `sameStored`, `summarizeUpdate`, and:
   - `resolveLiveTarget(ref, chaId)`: `gone` when `indexOf(ref) === -1` or chaId differs (never by chaId alone, characterPutBack.ts:257-263); `stub` (stub.ts:11), `group`, `trashed`, `work` (chatOrigin.ts:1067), `groupWork` (:1061-1066), `restore`.
   - `applyCardUpdate(ref, chaId, incomingShape, carriage, sections, deps{clone (safeStructuredClone, rfdc fallback, polyfill.ts:15-21), now, newId})`, synchronous: (a) `resolveLiveTarget`, `nothingSelected`; (b) clone phase: effective entries of `projectUpdate(live, …)` (throw: `unreadable`; none: `noChange`, nothing pushed or marked), one write copy `clone(after.value)` per entry, snapshot `clone({...live, chats: []})` with one empty chat (CC:1776-1782), chatPage 0, chatFolders [], fresh chaId, trashTime=now, name kept (MC-7351); (c) `markBootWrite()`, push, `snapshotRef = DBState.db.characters[i]` in the same stretch (CC:63-68; set trap stores `proxy(value)`, patched proxy.js:434, :442-446); (d) write copy when `after.had`, else `delete`, parent first; (e) `markCharacterForSave` both chaIds (characterSaveMarks.ts:114); (f) return {ref, chaId, snapshotRef, snapshotChaId, trashedAt, entries, name, sectionCount}.
   - `restorePrevious(result)`, synchronous codes (S2 wraps into `UndoAction`, toastHost.svelte.ts:63-73): `resolveLiveTarget`; `snapshotGone` unless `indexOf(snapshotRef) !== -1 && snapshotRef.trashTime === trashedAt`; `liveShape = installedShape(live)` (`unreadable`); `editedSince` unless `sameStored(liveShape at path, after)` for every entry incl. nested and clamp; write `clone(before.value)` or `delete`; restore parent (delete a created, now-empty `extentions`); mark. Snapshot stays in Trash (Q3).
3. Refusals are codes; no en.ts keys.

**Stage 2 (PR 2, after asking the maintainer; MC-3621/3622)**
- Menu: `openBulkMenu` (GridCatalog.svelte:687) gains 'update' for one non-group, non-stub character held as the list object (as `studioPick`, :665); hidden for groups; stub, work or open restore gives a message; guard released (:750-753); `selectFileByDom(['*'],'single')`.
- Read (`cardUpdateFlow.ts`): one-item `runImportBatch` with its own `title` (importBatch.ts:43), steps `['read','check','assets']`; the item calls `importCharacterFile({returnCharacter:true})`, keeps `{character, carriage}`, returns `declined` (close, no "Imported 1 item", no Undo record; importBatch.ts:184-190, :363-367). Failure headline says "import" (known limitation). Low-level decline closes silently (grill 8, `Agents/mc/199.md`). Then `shapeIncoming` once; `unreadable` says "nothing was updated".
- Sheet (plain text, never `{@html}`): the flow computes `summarizeUpdate` once before mounting, outside any `$derived`/effect, and passes plain data (characterReconcile.ts:38-40 trap). Names side by side (mismatch warns), version, thumbnails (new only under I), greetings warning (MC-7350), markers, counts, "will remove N", flags, disabled reasons (format; "card has no RisuAI settings", MC-7355), module note (MC-7354), a "not applied" note for an old card with post-history instructions. Update disabled unless a ticked section changed; refusal says "nothing was updated"; open chat allowed.
- Toast: `postUndoToast`, order-undo duration, character + section count + "old version is in Trash"; one text per Restore code. en.ts + 7 locales (MC-058), localeParity.

## Expected files
- S1 code: `characterCards.ts`, `importBatch.ts` (type), new `cardUpdate.ts`. CH imported, not changed.
- S1 tests (under `src/ts/`): `cardUpdate.test.ts` (projection, summary, equality, T14g), new `cardUpdate.lifecycle.test.ts` (T28-T30, real reader and CH), `cardUpdate.svelte.test.ts` (`$state` DBState as libraryUndo.dirtyTracking.svelte.test.ts:21-27), `characterCards.returnCharacter.test.ts`, `storage/tests/store2/cardUpdate.roundTrip.test.ts`, `cardUpdate.bin.test.ts`.
- S1 records: `Agents/stages/199/STAGE_HANDOFF.md`, `Agents/mc/199.md` (Q9, grill 8, post-history and newGenData not carried).
- S2: `GridCatalog.svelte`, new `src/lib/UI/Home/CardUpdateSheet.svelte`, new `src/ts/cardUpdateFlow.ts`, en.ts + 7 locales, sheet/flow/menu tests.

## Invariants and compatibility
- I1 identity: same object, index, chaId.
- I2 whitelist: only effective entry paths of selected sections change; bit-equal otherwise (`private`, `extentions.risutanium_*`, `ccAssets` under a v2 image, `pngExif` without an effective image, `newGenData` without N, every chat note); lowLevelAccess only with triggerscript.
- I3 atomicity: guards, both shapes, projection and clones before the first write, one synchronous stretch; a throw writes and marks nothing.
- I4 dirty tracking: both slots marked in the stretch; marked chaId encoded whole (codec/scoped.ts:39-46); snapshot resident (characterPutBack.ts:21-22).
- I5 assets: saved before the apply, none deleted; old keys referenced by the snapshot (globalApi.svelte.ts:2089-2134).
- I6 chats: unchanged, also after the next open; the snapshot carries none.
- I7 Restore: checks exactly the written entries against `after` on the installed shape; writes raw `before`; target bit-equal to its pre-update value at every entry path.
- I8 one definition: one `projectUpdate`; every equality is `installedShape` + `sameStored`; the normaliser is CH's. No equality fixture is a clone of the target.
- I9 rune identity: `ref`, `snapshotRef` are slots read from `DBState.db.characters`.
- I10 fixed point: every written value comes from `installedShape(incoming)`, so a later open leaves written raw values unchanged. Defence in depth (G1-OPUS-4 Simpler path): the shape comparisons do not rest on it; T31 asserts it directly.
- MC-175/223/774/350: no new key or type (T15, T15b); PR-body limitation: upstream purges the snapshot after 3 days. MC-149 archived stubs refused; MC-129 running work on the target or a listing group refused; MC-150 snapshot is an ordinary trashed slot on the existing Trash path.

## Acceptance scenarios
- A1 all sections: projected paths = incoming shape; kept fields unchanged (incl. `risutanium_asset_folders`); stale `moduleNoneImage` dropped; lowLevelAccess follows the card; bookless card leaves `loreSettings` absent. A2 subset: rest unchanged. A3 non-selected target: both marked, markBootWrite once.
- A4 snapshot: pre-update card and name, one empty chat, chatPage 0, chatFolders [], new chaId, trashTime=now, no order entry, no aliasing; `snapshotRef` is the rune slot.
- A5 greetings 3 to 1 with firstMsgIndex 2 gives -1; chats unchanged.
- A6 refusals, nothing written/pushed/marked: stub, group, trashed, own or listing-group work, open restore, empty selection, no effective entry, `gone` (stub swap or splice).
- A6b `risutanium_asset_folders` only in live, or reordered `sdData` keys: unchanged, `noChange`.
- A7 clone throws, or `installedShape` throws (`unreadable`): nothing written or marked.
- A8 each route returns character + `carriage`, no slot; failing save `failed`, decline `declined`; counter as an ordinary import.
- A9 old/tavern card offers only S,O fields, never `postHistoryInstructions`. A9b image-less format keeps the live image and `pngExif`. A9c v2 without `risuai` offers no R field (reasons shown). A9d charx with module, no `risuai`: regex/triggers/lore from the module, `risuExt` false. A9e Risu card without `newGenData`, advanced ticked: the user's `newGenData` unchanged; with it, replaced.
- A10 Restore puts back fields and clamp; refuses `editedSince` (reassign, pushed lore entry, changed clamp), `gone`/`stub`, `trashed`, `work`, `groupWork`, `restore`, `snapshotGone`; untouched update on a rune DBState gives `ok`.
- A10b portrait + `pngExif`, PNG v2 without `pngExif`, Restore: both back; no `extentions` + card `pngExif`, Restore: `extentions` absent.
- A14 fixed point: target installed from F by this build, reloaded and opened once (real normaliser), vs a fresh read of F: zero effective entries, `noChange`, nothing pushed or marked; same for a never-opened target, raw and reloaded.
- A15 Restore after open: apply a real change, open (real normaliser), Restore `ok`, bit-equal at entry paths.
- A16 old card with post-history instructions: no entry; after apply and open every chat `note` and live `postHistoryInstructions` bit-equal.
- A17 identical PNG on a classic-picker portrait: look unchanged, `pngExif` kept.
- A11 (S2) read, Cancel, refusal, `unreadable` or decline: no sheet; nothing written except assets the reader saved (orphans: known limitation, PR body). A12 (S2) sheet: defaults, flags, reasons, module and post-history notes, warnings, "will remove N", Update disabled when no ticked section changed. A13 (S2) toast names character and section count, says Trash, one text per Restore code; own task title.

## Required tests
RR regression reproducer, CG compatibility guard. `cardUpdate.ts` is absent at f2cfc3b89 and import failures do not qualify, so new-code RRs name a mutant base; all RRs DESIGNED, NOT DEMONSTRATED. Fixtures follow the producer (MC-329): `createBaseV2`/`createBaseV3` (CC:1997/2617) export output read through the real reader, `readOldCard` shapes, the charxImport.test.ts helper. **(R)**: `cardUpdate.svelte.test.ts`, DBState `$state`, targets pushed and `ref` read back. **Lifecycle rule** (T13e, T28-T32): real CH `characterFormatUpdate` (CH deps mocked as loreEntryMigration.test.ts:7-22; never `vi.mock` of CH) and a content-derived `saveAsset` key (real `sha256Hex` or a byte hash), so two reads agree as in production. Every refusal row asserts nothing written, pushed or marked.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A8 JSON v2/v3 | RR | f2cfc3b89: slot pushed, `character` undefined | export-built JSON |
| T2 | A8 PNG spec/tavern, YAML, old JSON | RR | f2cfc3b89: slot pushed (CC:999/1003/359/339) | export chunk writer; `readOldCard` |
| T2c | A9d | RR | M40: `risuExt` true | charx + module, no `risuai` |
| T3 | charx returnCharacter; failing save | CG before/after | n/a | charxImport helper |
| T4 | low-level decline | CG before/after | n/a | v2 JSON |
| T5 (R) | A1/I2 | RR | M1/M3/M36/M45/M56 | sentinels; `moduleNoneImage`; lowLevelAccess; bookless |
| T6 (R) | A2 | RR | M2 | same |
| T7 (R) | A3 | RR | M4/M5 | spy tracker |
| T8 (R) | A4 | RR | M8/M9/M10/M24/M48/M55 | 2 chats, one cold-pointer; clone spy |
| T9 (R) | A5 | RR | M11/M12 | 3 greetings, fmIndex 2 |
| T10 (R) | I1 | RR | M13 | listing group |
| T11 (R) | A6 own work, stub | RR | M7/M22 | `hasWorkIn` true after the plan; `coldstorage:'u'` |
| T11b (R) | A6 listing-group work | RR | M25 | `hasWorkIn` true for the group only |
| T11c (R) | A6 gone, `reason === 'gone'` both ways | RR | M35 | stub swap; splice |
| T11d (R) | A6 trashed target, apply | RR | M21 (`trashed` accepted) | target with `trashTime` set |
| T11e (R) | A6 group target, apply | RR | M21 (`group` accepted) | `type:'group'` slot |
| T11f (R) | A6 open restore, apply | RR | M67 | restore in progress on the target |
| T11g (R) | A6 empty selection | RR | M68 | `sections: []` |
| T12 (R) | A7 | RR | M14/M64 | clone throws; bigint in live `defaultVariables` |
| T13 | A9; asserts the **carried-field list** of `projectUpdate` (no `postHistoryInstructions` path in any section), not only effective entries | RR | M17/M63 | old JSON with post-history instructions |
| T13b | A9b | RR | M37/M38 | image-less v2 vs portrait + `pngExif`; advanced only |
| T13c | A9c | RR | M39 | export-built v2 minus `risuai` |
| T13d | A17 | RR | M57 | classic-picker portrait + `pngExif`; PNG v2 of the same bytes |
| T13e (R) | A9e | RR | M66 (user `newGenData` replaced by defaults) | target `viewScreen:'emotion'`, user `newGenData.emotionInstructions:'mine'`; export-built Risu v2 with `risuai` minus `newGenData` (`viewScreen:'imggen'`), all sections: no newGenData entry, value bit-equal; second card with `newGenData`: entry present |
| T14 (R) | A10 | RR | M18/M19/M47/M55 | untouched `ok`; reassign; pushed entry; restored snapshot |
| T14b | 5 to 0, greetings, name, A6b | RR | M26/M27/M52/M54 | target export minus folder key; `sdData` keys reversed |
| T14b2 (R) | A6b via apply | RR | M52 | `noChange`, no mark |
| T14c (R) | A10 guards | RR | M41 | swap, trash, work, group work, restore |
| T14d (R) | A10 clamp | RR | M43 | A5 then Restore |
| T14e/f (R) | A10b | RR | M49/M50/M51 | portrait + `pngExif`; no `extentions` |
| T14g | A10, plain-object DBState | RR | M42 | apply, push a lore entry, Restore `editedSince` |
| T28 | A14 table, projection + summary | RR | M58 (opened: lore, backgroundHTML changed); M58b (reload: lore, creator, N4); M59 (never-opened); M59c, M60 (opened) | rows: Risu v2, non-Risu v2, v3 with `risuai`, old/tavern, charx with module. Card: book entry `hello <user>` with `risu_activationPercent: 30`, no `backgroundHTML`, no `character_version`; Risu rows without and with `newGenData`. Target states: raw read; `toPlainJson`; that plus real `characterFormatUpdate` plus `toPlainJson`. Incoming: second read of the bytes, `shapeIncoming` |
| T28b (R) | A14 via apply | RR | M58/M59 | opened row pushed: `noChange`, nothing marked |
| T29 | `installedShape` idempotent | CG (guards a future non-idempotent normaliser step) | n/a | T28 incomings |
| T30 | `characterFormatUpdate` on an object writes no slot | CG before/after | n/a | `setCharacterByIndex` spy |
| T31 (R) | A15 and I10 | RR | M61: right after the apply, `characterFormatUpdate(index)` changes the raw live value at a written lore path (`bookVersion`, migrated `content`), so the direct I10 assertion fails (G1-OPUS-4 E1: the shape-based `editedSince` alone masks M61). The Restore `ok` step kills the M61+M62 pair | Risu v2 X then X' with changed lore `hello <user>`; snapshot raw live at entry paths after the apply; `characterFormatUpdate(index)`; assert bit-equal; Restore `ok`; plus the no-backgroundHTML row |
| T32 (R) | A16 | RR | M63: live `postHistoryInstructions` `''` becomes `null` (the shape nulls the moved field, CH:1038-1041, so no note gains text; G1-OPUS-4 E2) | target installed from an export-built v2 card (holds `''`, CC:1796), notes `'n'`; old JSON card with post-history; apply; `characterFormatUpdate(index)`; notes and `postHistoryInstructions` bit-equal |
| T15 | store2 `roundTrip(dbWithCharacters([target, snapshot]))` (codecFixtures.ts:121/:567) | CG once module exists | n/a | slots from apply |
| T15b | `decodeRisuSave(encodeRisuSaveLegacy(db, mode))`, both modes | CG | n/a | same |
| T16 | existing `characterCards.*`, `modules.importCharx`, `modules.batchImport`, `loreEntryMigration` | CG before/after | n/a | existing |
| T27 | A8 counter | CG before/after | n/a | PNG v2, JSON v2 |
| T17 S2 | menu | RR vs f2cfc3b89 | M28 | GridCatalog harness |
| T18 S2 | defaults, flags, reasons, notes | RR | M23/M39 | component |
| T19 S2 | localeParity | CG | n/a | existing |
| T20 S2 | Update disabled (A6b card, T28 opened row) | RR | M26/M29/M52/M58 | component |
| T21-23 S2 | greetings warning; mismatch; remove N | RR | M30/M31/M27 | component |
| T24 S2 | refusal, decline, Cancel, `unreadable`: no sheet | RR | M32/M46 | flow, reader mocked |
| T24b S2 | `close`, no `importTaskImported`; own title | RR | M44 | real `runImportBatch` |
| T24c S2 | summary once, outside tracking | RR | M65 | count `summarizeUpdate` calls after a live field write |
| T25 S2 | toast and refusal texts | RR + CG | M33 | `postUndoToast` spy |
| T26 S2 | `<img onerror>` literal | RR (`{@html}` base) | M34 | jsdom, MC-239 |

## Mutants to kill
Every mutant in force, one rule broken each. The rev 3/4 wording of M1-M56 is no longer in the dossier, so M23-M34 and M24 are restated from the rows that kill them; their rule is unchanged.

| id | rule broken | killer |
|---|---|---|
| M1 | apply is `Object.assign(live, incoming)` | T5 |
| M2 | section selection ignored | T6 |
| M3 | a never-written field (e.g. `private`, `risutanium_asset_folders`) written | T5 |
| M4 | target not marked for save | T7 |
| M5 | no `markBootWrite` before the push | T7 |
| M7 | stub not refused | T11 |
| M8 | no snapshot pushed | T8 |
| M9 | shallow snapshot sharing nested values with live | T8 |
| M10 | snapshot reuses the target chaId | T8 |
| M11 | no clamp | T9 |
| M12 | clamp also rewrites chat fmIndex | T9 |
| M13 | delete and reimport instead of in-place patch | T10 |
| M14 | a clone runs after the first write | T12 |
| M15 | `returnCharacter` ignored on JSON/YAML/PNG | T1/T2 |
| M16 | slot pushed and character returned | T1/T2 |
| M17 | old card offers every section | T13 |
| M18 | Restore without the `editedSince` check | T14 |
| M19 | Restore does not mark the target | T14 |
| M21 | group or trashed target accepted by the apply | T11d/T11e |
| M22 | guards run only at sheet time, not in `applyCardUpdate` | T11 |
| M23 | a section not ticked by default, or a flag/disabled reason missing | T18 |
| M24 | snapshot not in Trash (`trashTime` unset or not `now`) | T8 |
| M25 | listing-group work not refused | T11b |
| M26 | identical card summarised as changed | T14b/T20 |
| M27 | emptied list not counted as "will remove N" | T14b/T23 |
| M28 | menu entry shown for a group or a multi-selection | T17 |
| M29 | Update enabled with no changed ticked section | T20 |
| M30 | greetings warning missing | T21 |
| M31 | name mismatch blocks instead of warning | T22 |
| M32 | sheet opens after a refusal | T24 |
| M33 | toast lacks name/section count, or a Restore code lacks its text | T25 |
| M34 | card text rendered through `{@html}` | T26 |
| M35 | target resolved by chaId alone | T11c |
| M36 | `extentions` written wholesale | T5 |
| M37 | image written without its `pngExif` entry | T13b |
| M38 | image copied though not carried | T13b |
| M39 | an R field offered without `risuai` | T13c/T18 |
| M40 | carriage read after the charx merge | T2c |
| M41 | Restore without `resolveLiveTarget` | T14c |
| M42 | apply assigns the kept `after` (EQUIVALENT on rune DBState, proxy.js:426-447) | T14g |
| M43 | clamp not a projection entry | T14d |
| M44 | read returns `imported` | T24b |
| M45 | triggers written without lowLevelAccess | T5 |
| M46 | sheet opens after Cancel | T24 |
| M47 | Restore accepts a snapshot restored from Trash | T14 |
| M48 | snapshot carries chats | T8 |
| M49 | Restore skips nested paths | T14e |
| M50 | Restore assigns `undefined` for `!before.had` | T14f |
| M51 | Restore leaves a created parent | T14f |
| M52 | changed/`noChange` read the raw incoming `extentions` | T14b/T14b2/T20 |
| M54 | key-order-sensitive equality | T14b |
| M55 | result keeps the raw pushed snapshot (rune DBState only) | T8/T14 |
| M56 | merge keeps stale live card keys | T5 |
| M57 | `pngExif` entry without an effective image | T13d |
| M58 | compare with `toPlainJson` only, no normaliser | T28/T28b/T20 |
| M58b | raw comparison (N4) | T28 reload row |
| M59 | shape on incoming only | T28 never-opened row |
| M59c | shape on live only | T28 opened row |
| M60 | shape uses `applyCharacterDefaults` instead of CH's normaliser | T28 opened row |
| M61 | apply writes the unshaped incoming (breaks I10) | T31 (direct I10 assertion) |
| M63 | `postHistoryInstructions` carried for O | T13 (carried list), T32 |
| M64 | live shape computed after the push | T12 |
| M65 | sheet summary derived reactively from the live proxy | T24c |
| M66 | `newGenData` carried under R without N | T13e |
| M67 | open restore not refused by the apply | T11f |
| M68 | empty selection not refused (snapshot pushed, nothing written) | T11g |

- EQUIVALENT, not in the kill list: M62 (`editedSince` on raw live values): written values are fixed points, so raw and shaped live agree on entry paths (probe rows 5/5b). T31's Restore step kills the M61+M62 pair.
- Retired:
  - M6 (rev 3; G1-ADV-1/2).
  - M20 and M53 (rev 5.2). Neither has a surviving definition or a tabled killer in the dossier. They are not reintroduced; the table above is the complete set in force.

## Risks and trade-offs
- Review route (ADVISOR-1 item 7) is done: G1-OPUS-4 and G1-ADV-4 returned [EDITORIAL]. Rev 5.2 changes only test-table and limitation text.
- No extraction: importing CH leaves a function that mutates every opened character untouched and needs no MC-091 amendment; CH accepts a detached object; 72 test files import real CH (G1-OPUS-4 grep). Cost: CH's import graph in `cardUpdate.ts` (no cycle: nothing CH imports reaches the new module). If CH cannot load in the lifecycle test, fall back to the advisor's extraction beside `applyCharacterDefaults` with T30 as guard, after an Orchestrator scope amendment.
- Cost: `installedShape(live)` walks card fields twice plus the normaliser, once per sheet open, apply and Restore; chats excluded; comparable to the snapshot clone.
- Known limitation (G1-OPUS-4 E3; PR body): `newGenData` and the screen mode are carried separately (`newGenData` only under N, per the arbitration), so mode-specific defaults can mismatch:
  - (a) Look changes `viewScreen`/`inlayViewScreen`, the card has no `newGenData`, and the target was opened under the old mode. The old mode's defaults stay; for imggen `prompt`/`instructions` stay `""` where a fresh import gives `"best quality, {{slot}}"`. These are read at stableDiff.ts:67, :103-104 and index.svelte.ts:1655, :1661.
  - (b) A never-opened target is updated to another mode, opened (which fills the new mode's defaults), then Restored. `viewScreen` returns but `newGenData` is not an entry (probe6 row 4: emotion `emotionInstructions` `""`).
  - (c) With N and look unticked, the card's value can belong to another mode than the kept `viewScreen`.
  - Mitigations: no data loss, since user-authored strings survive (inlayScreenFill.ts:27-32). Rare, since Risu's own export writes `newGenData` (CC:2077, :2734). Recoverable by toggling the mode (CharConfigPanel and screenModeFill.ts:45-46 refill).
  - The reviewer's derived-entry alternative is not adopted, because rev 5.2 changes no behaviour.
- Residual (G1-OPUS-4 E4; PR body): A14's fixed point holds for characters installed by this build's builder. Characters installed long ago by older upstream builders can differ in nested lore keys or asset-key naming, so they read "changed" against the same card file.
  - This is correct under grill 13 (RULINGS.md:33) and safe: the apply writes the current shape and the snapshot keeps the old one.
  - But S2's "Update disabled" is not guaranteed for such characters.
- `had:false` for raw `undefined`: Restore deletes where `undefined` was held; JSON-equal (T15/T15b). Put-back swap while the sheet is open gives `gone` (no pin). Greetings change live in chats with a warning (MC-7350); after reload Trash is the only way back.

## Rewrite alternative
Not required: no "Simpler path" substantiates a structural cause; ADVISOR-1 rules a rewrite out.

## Finding dispositions
**Gate 1 round 4 editorial dispositions**
| finding | disposition |
|---|---|
| ADV-4 E1 mutant definitions missing | FIXED: Mutants table defines every mutant in force (id, rule, killer). |
| ADV-4 E2 M20, M53, A6 rows | FIXED: M20 and M53 retired with a note. A6 apply refusals named T11d (trashed), T11e (group), T11f (open restore, M67), T11g (empty selection, M68). |
| OPUS-4 E1 T31 cannot kill M61 | FIXED (first option): T31 asserts I10 directly after the open; M61's killer restated; I10 marked defence in depth. |
| OPUS-4 E2 T32 expected failure | FIXED: `''` becomes `null` on a v2-installed target; T13 asserts the carried list. |
| OPUS-4 E3 newGenData/mode mismatch | RECORDED as known limitation (Risks, PR body), cases (a)-(c) with the reviewer's evidence. |
| OPUS-4 E4 fixed point relative to this build | RECORDED as residual (Risks, PR body); A14 says "installed by this build". |

**Gate 1 round 3 dispositions** (all CLOSED by G1-OPUS-4/G1-ADV-4)
| finding | disposition |
|---|---|
| OPUS N4 stored-shape equality | FIXED: installed shape for "changed", `noChange`, `editedSince`; shaped writes (Installed shape, Stage 1 step 2, I8, I10, A14-A15, T28-T31, M58-M61). |
| OPUS E7 / E8 | FIXED: M42 by T14g; Pairing, A17, T13d, M57. |
| OPUS Simpler path (`$state.snapshot`) | Not adopted: `cardUpdate.ts` is plain `.ts`; `toPlainJson` detaches; `deps.clone` stays for A7. |
| ADV E1 / E2 | FIXED inline; E2 ACCEPTED as known limitation (Clamp). |
| ADVISOR items 1-7, investigations | Installed shape, T28-T32, M57-M66, prompts row, Risks, Premises. |
| Rev 5 open item (newGenData) | FIXED per arbitration: code N, A9e, T13e, M66. |
| Rounds 1-2 | CLOSED. |

Rebutted: none.

## Premises
REOPENED at f2cfc3b89 (direct reads): CH:978-1104; loreEntryMigration.ts:8-22; inlayScreenFill.ts:34-66; characterDefaults.ts:21-47; NZ:10-19, :35-110; CC:45-69, :430-489, :975-1004, :1365-1414, :1540-1852, :1940-1993; modules.ts:486-652; processzip.ts:2022-2044; globalApi.svelte.ts:381-419, :580-610; database.svelte.ts:755-792, :1636-1648, :2525-2533; bootstrap.ts:690-823. INHERITED from G1-OPUS-4 (its executed probe6 and greps): the E1-E4 evidence cited above.

**Investigation 1: card-field writers without a user edit** (src, non-test)
- `characterFormatUpdate(` has 10 call sites, COMPLETE for the literal and re-grepped by G1-OPUS-4: CH:1912, :1991, :2022, :2028; homeStudio.svelte.ts:172, :193; StudioGroupForm.svelte:199; playgroundChat.ts:65; coldMemberRestore.ts:53; group.ts:36. This is the normaliser inside the shape.
- `applyCharacterDefaults(` has 4 calls (bootstrap.ts:722, CH:987, coldCharacterAccess.ts:54, :121), a subset of the normaliser.
- Boot `checkClean` and the `sdData` fill (bootstrap.ts:755-799) apply only to databases from before formats 2 and 3.
- `setDatabase` (database.svelte.ts:762-767) touches chat streaming state only.
- The `.bin` import (drive/storeImport.ts:1065-1089) writes and reloads; it has no repair or migration call (grep, 0 matches). The data then passes boot and the codec (NZ:10-19).
- `repairCharacterTree` touches only chaId, members, chats, order and personas.
- The `updateInlayScreen` and `migrateLoreEntryToV2` callers are user actions; moduleLorebookRepair.ts:38 handles modules.
- Image and asset-list writes are classified by function (34 lines, PARTIAL).
- Result: the only non-edit normaliser is the open-time one. The pre-build-install case is E4's residual.

**Investigation 2: builder determinism**
- `uuidv4` appears only in chats and chaId (CC:1379/1391, :1777/1789), the VITS id (:1665) and the module id (modules.ts:650), none of them written.
- Asset keys are a content hash plus the extension (globalApi.svelte.ts:396-405, :586-592; processzip.ts:2038; modules.ts:557/:600).
- No `Date.now` on the read path. byaf makes no uuid, Date or random calls (G1-OPUS-4 grep, 0 matches).
- Result: two reads of one file agree when the test's `saveAsset` key is content-derived.

**Investigation 3: diagnostic, executed**
- Command: `node --experimental-transform-types --no-warnings probe5.mjs <worktree>` (Node v24.19.0) in `%TEMP%\risu-b715\t199\designer5-scratch`. Helpers were REAL; the `characterFormatUpdate` body was a REPLICA.
- Output rows:
  - row 1 (N4 fix only): `[globalLore, backgroundHTML, newGenData]`;
  - rows 2/3/3b: `[]`;
  - row 4 (idempotent): `[]`;
  - rows 5/5b: `[]`.
- The worktree was clean afterwards. Under rev 5.1, `newGenData` is not compared without N.
- This is not a pre-fix demonstration of any repository test.

INHERITED (CLOSED by G1-OPUS-2/3/4): carriage lines, `extentions` audit, reader routes, importBatch/importProgress, characterPutBack, stub.ts, polyfill, GridCatalog, the .bin pattern, contract traces (save marks, markBootWrite, keep set, codec/scoped.ts, getUncleanablesSync, proxy set trap). INHERITED from RULINGS.md: rulings 1-7, no-pin, MC-7350..7355, the post-history and newGenData arbitrations.

## Open items
- None. The old-card "not applied" note is S2 wording under the existing arbitration. The PR body's known limitations are the snapshot purge, the orphan assets, the "import" headline, the stale clamp, E3 and E4.
- Artifacts: this file and `%TEMP%\risu-b715\t199\designer5-scratch\probe5.mjs`. No repository writes.
