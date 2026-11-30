STATUS: PLAN READY

# #708 stage SC-3 plan, version 2: the Studio scripts form shell (Tier 2)

Revision after Gate 1 round 1 `[REJECT]` (`%TEMP%\risu-b715\708-sc3\g1r1.md`). This is a standalone document: it replaces version 1 whole. Intended repository path: `Agents/stages/708/SC3_PLAN.md` in worktree `C:\Projects\RisuAI\.claude\worktrees\708-sc3` (the orchestrator copies it there). Snapshot read: that worktree at `a871717dd`.

## Summary

- **New form `StudioScriptsForm.svelte`** on the `scripts` kind. It mounts for a loaded character and a loaded module, and read-only for a later copy of a shared module id.
- **Two small children.** `StudioScriptsConfirm.svelte` holds the mode and import sheets. `StudioScriptsRows.svelte` shows rows as text: the E-a′ inert view and the interim V2/V1 bodies.
- **What the form renders.** The header: mode chips, the Low Level status line, and Import/Export in V2. The Lua view and the legacy (`triggercode`) view, each with the shared "still run" notes. The empty state, the E-a and E-a′ views, and CharacterJS with its latch.
- **Writes.** Trigger writes go only through the SC-2b builders and `service.objEdit`. CharacterJS writes go through `service.editText`.
- **F1 decision (orchestrator, option (b)).** SC-3's limits gain `LongTextField.svelte`, with a display-only, default-on prop `cbsAssist`. `false` removes the token chip, the `{ }` macro-insert button with its Ctrl+Shift+Space shortcut, and the `{{` CBS macro picker. `studio-scripts-lua` and `studio-scripts-charjs` pass `false`. Every other field is unchanged.
- **One extra file this plan needs: `LongTextFocus.svelte`.** It must forward the prop to its nested field, or the full-screen layer would show all three again. That two-line forward needs the orchestrator to amend the limits (Open item O-A).
- **Untouched.** `StudioCharacterHtmlForm.svelte` is not edited. Carry-overs (d) and (e) stay deferred to SC-12; the same prop serves (d) then.
- **No history-core edit.** Carry-over (c) is already met: `fieldRegistry.ts:346` names `studio-scripts-form` / `studio-scripts-charjs`.
- **`areaParts.test.ts` needs no edit**, because every part is a literal.
- **Keys and parts.** 21 new keys; the translator writes the 7 locales in the same PR. 27 parts.
- **Open questions.** No maintainer question is open.

## Requirements and scope

**Authority.**
- `docs/design/studio/SCRIPTS_SPEC.md`: §3.1, §3.2 (header, body table, Lua, popup, mode switch), §3.6, §3.9, §3.10, §3.11, §3.12, §5, §6 (SC-3 keys), §8 (SC-3 parts), the §9 TS rows of §10's SC-3 row, §9.1, and §10 row SC-3.
- Decisions:
  - MC-4030 (parity);
  - MC-4043 (app-wide settings are read, never written);
  - MC-4110;
  - MC-4111 (an import asks when the flag reads on);
  - MC-4112 (replays never ask);
  - MC-4113 (CharacterJS is editable);
  - MC-4114 (through SC-0; untouched here);
  - MC-4184 (the chip on 배경 HTML is an interim deviation, not extended to these fields);
  - MC-5450 (strict index plus anchor; SC-3 uses only row-0 anchors).

**In:**
- everything in §10's SC-3 row;
- the `StudioDetail` mounts;
- the `scriptModeOf` comment fix;
- the `cbsAssist` prop and its tests;
- 21 keys and localeParity;
- the existing-test census and moves below;
- the SC-0 carry-over: "SC-3 panel tests cover the `trigger` step-text dispatch".

**Out:**
- SC-4: events, effects, the header note `studioScriptsHeaderEffects`, the every-trigger marker, pending rows;
- SC-5: the sheet and the picker;
- SC-11: the V1 editor;
- SC-12: classic-link removal. The classic link **stays** on the scripts kinds (spec K3).
- History-core files.
- `StudioCharacterHtmlForm.svelte`, so carry-overs (d) and (e) wait for SC-12.

**What SC-3 renders per body (the mount contract for SC-4 and SC-11).**
- `scriptsBodyOf(list)` is a pure function exported from the form's `<script module>`. The precedent is `StudioCombined.svelte`, which exports `combinedKindOf`.
- The list is read live. An absent or `null` module `trigger` reads as `[]`.
- The checks run in table order:

| Body | Predicate | SC-3 renders |
|---|---|---|
| `unreadable` | not an array, or non-empty with `!isEditorReadable(list[0])` | `studio-scripts-unreadable` with `studioScriptsUnreadable`, then `StudioScriptsRows` over all rows. A not-editor-readable row is a `studio-scripts-unreadable-row` with `studioScriptsUnreadableRow` and its clipped JSON text. A non-array value shows as one clipped JSON text. |
| `empty` | length 0 | the hint `studioScriptsModeEmpty` only. Before SC-11 there are only the hint and the chips (§3.2). |
| `lua` | row 0's first effect is a plain object with type `triggerlua` | Lua view |
| `legacy` | type `triggercode` | legacy view |
| `v2` | type `v2Header` | **mount point for SC-4.** Interim: `StudioScriptsRows` over rows 1..n (names; unreadable rows marked). Import and Export sit in the header. |
| `v1` | anything else | **mount point for SC-11.** Interim: `triggerV1Warning`, then `StudioScriptsRows` over all rows. |

SC-4 and SC-11 mount only inside the `v2` and `v1` branches. This is the E4 gate: no view offers `buildEvent*` or `buildV1Row*` while row 0 is not editor-readable.

## Approach and stages

One coder stage (Sonnet), then the translator (7 locales), then Gate 2 (opus-reviewer, for security). Order inside the stage:

1. **`LongTextField.svelte` prop `cbsAssist?: boolean`, default `true`.** It is display-only and leaves the write path (controller, port) untouched. When it is `false`:
   - `<LongTextTokens>` is not rendered. `requestCount` and `runTokens` return before calling `requestTokens`, so `chipView` stays null and `describedBy` never names `chipId`.
   - The `studio-lt-braces` button is not rendered. `openSheet` returns at once, so the button, the Ctrl+Shift+Space branch of `onKeydown` and the `MacroSheet` never open.
   - `triggerAtCaret` skips `macroTrigger`, so typing `{{` opens no picker. `extraPicks` keeps working; neither SC-3 field passes it.

   `LongTextFocus.svelte` gains the same optional prop and passes it to its nested `LongTextField`; `LongTextField` passes `{cbsAssist}` to `<LongTextFocus>` (O-A).
2. **Pure helpers** in `StudioScriptsForm.svelte` `<script module>`:
   - `scriptsBodyOf`;
   - `firstEffectType(list)`: a safe read of `list[0].effect[0].type`;
   - `lowLevelOn(raw) = Boolean(raw)`;
   - `charjsShown(raw, showUnrecommended, latched) = Boolean(raw) || showUnrecommended === true || latched`;
   - `parseTriggerImport(bytes)`, which returns `{kind:'rows', entries}` or `{kind:'none'}`;
   - `triggerExportText(list) = JSON.stringify(list.slice(1), null, 2)`;
   - `scriptsRefusalText(result, op, owner)`.
3. `StudioScriptsConfirm.svelte` and `StudioScriptsRows.svelte`.
4. The form.
5. The `StudioDetail` mounts.
6. The `en.ts` keys and the `scriptModeOf` comment.
7. The existing-test census edits, then the new tests.
8. Mutants, in a scratch copy under %TEMP%, never in the worktree.

**Form state and derivations.** Svelte 5 runes; `DBState.db`, never `$DBState`.
- **Props:** `ownerType: 'character' | 'module'`, `selectionKey: string` (the Studio owner key, for `selectStudioNode`), `chaId: string`, `moduleId: string | null`, `slotIndex: number | null`, `readOnlyCopy?: boolean`.
- **History owner:** `characterOwnerKey(chaId)` or `moduleOwnerKey(moduleId)`, taken untracked at mount. The form is keyed by owner in `StudioDetail`.
- **Visit and ack effect:** as in `StudioCharacterHtmlForm` and `StudioModuleAdvancedForm`: `beginOwnerVisit`, plus `beginModuleAck` for a module. A `readOnlyCopy` does neither. Without a service, call `ensureStudioHistory`.
- **`holder` (`$derived`):**
  - for a character, `DBState.db.characters.find(chaId)`, never a group;
  - for a module, the row at `slotIndex` with the same id; when it is not there and the view is not `readOnlyCopy`, the row found by id. A stub is excluded (S5 F8/G5).
  - It is read on every render and never kept.
- **Editability:** `view = service.view(owner)` (null for a copy). `editable = view?.editable === true && holder !== undefined && !readOnlyCopy`.
- **`list`, `rows`, `body`, `pressed`:**
  - `pressed` is V1 for `empty`/`v1`, Lua for `lua`, V2 for `v2`, and none for `legacy`/`unreadable`.
  - `v1ChipShown = !['triggercode','triggerlua','v2Header'].includes(firstEffectType(list)) || DBState.db.showDeprecatedTriggerV1 === true` (classic `v1Enabled || flag`).
- **`lowLevel = lowLevelOn(holder.lowLevelAccess)`:** the raw live value, never the registry reader and never `engineOn`.
- **Other state:**
  - `notice: string | null`, rendered as the existing `studio-form-refusal` (`role="alert"`);
  - `modeAsk: {target, offer} | null`;
  - `importAsk: {entries, headerAnchor} | null`;
  - `popup: LuaPopupOpen | null`;
  - `importing`;
  - `destroyed`;
  - `formToken = $props.id()`, giving `luaKey = triggerLuaKey(formToken)`;
  - `latched`.
- **`onDestroy`:** set `destroyed`, drop `popup` and `importAsk`, and call `service?.closeOpenStep(owner)`.

**Write runner.** `run(op)` returns `{ok:false, reason:'loading'}` unless the service and `holder` exist and the form is `editable`. Otherwise it calls `service.objEdit(owner, op.build)` and sets `notice = scriptsRefusalText(...)`. An ok or unchanged result clears it.

**How each refusal is surfaced** (`scriptsRefusalText`, in the read order the `triggerOps.ts` header makes binding):
1. `result.ok`: null.
2. `result.obj` present: `objRefusalText(result) ?? refusalTextOf(result, owner)`. That gives `studioScriptsUnreadableBlocks`, `studioScriptsModeWouldChange`, or the generic precondition text for `changed`.
3. `reason === 'precondition'` and `op.refusal()` is not null:
   - `unreadable` → `studioScriptsUnreadableBlocks`;
   - `changedElsewhere` → `studioScriptsChangedElsewhere`;
   - `modeWouldChange` → `studioScriptsModeWouldChange`;
   - `notAllowed` → `refusalText('precondition')`. SC-3's builders cannot produce it.
4. Otherwise `refusalTextOf(result, owner)`: gone, loading, restricted, not-selected.

Form-side refusals use the same texts:
- a chip tap on a non-array list, or where `switchOfferOf(rows) === null` → `studioScriptsUnreadableBlocks`;
- the import's row-0 precheck → `studioScriptsChangedElsewhere`.

**Mode switch (§3.2, D3).** A tap on chip `m`:
1. Not editable: nothing happens. The chips carry `aria-disabled`.
2. `m === pressed`: nothing, and no ask.
3. A non-array list, or `switchOfferOf(rows) === null`: notice UnreadableBlocks; nothing is written.
4. Offer `empty`:
   - V1 writes nothing;
   - Lua or V2 runs `run(buildModeSwitch(m, offer))` at once, without asking.
5. Offer `list`:
   - Set `modeAsk = {m, offer}`, with the offer taken at tap time.
   - The sheet `studio-scripts-mode-confirm` opens with `studioScriptsModeAskTitle` and `studioScriptsModeAskBody(offer.count)`. Cancel is first and focused; OK reads `studioScriptsModeAskConfirm`.
   - Confirm runs `run(buildModeSwitch(m, modeAsk.offer))`. The builder compares the live fingerprint with the offer's.
   - Cancel, Esc, the backdrop and Back write nothing.

The sheet follows `StudioLoreFolderConfirm.svelte`: `registerStudioBackLayer`, `role="alertdialog"`, a bottom sheet on the phone and centred from `sm`, `min-h-11`. Its parts are literal per branch (`kind: 'mode' | 'import'`).

**Lua view.**
- **The field:** `LongTextField` with
  - `part="studio-scripts-lua"`;
  - `mode="plain"` (no preview or overlay: `LongTextField.svelte:157, 215`);
  - `cbsAssist={false}` (no chip, braces or macro picker);
  - label `triggerScript`, `kind="advanced"`;
  - `editable` only while the form is; a copy gets `editable={false}`.
- **Port:**
  - `read` returns the live `rows[0].effect[0].code` when it is a string, else `''`;
  - `write(v)` is `run(buildLuaEdit(v, luaKey))`;
  - `closeStep` is `service.closeOpenStep(owner)`.
- **Buttons:**
  - "Open in code editor" (`studio-scripts-lua-editor`, `studioScriptsLuaEditor`);
  - Help (`studio-scripts-lua-help`, `helpBlock`), which runs `openURL(FORK_WIKI_LUA_SCRIPTING_URL)`.
- **Extra notes:** one `studio-scripts-extra` holding up to two `<p>`:
  - `studioScriptsExtraRows(rows.length - 1)` when there is more than one row;
  - `studioScriptsExtraEffects(row0.effect.length - 1)` when row 0 holds more than one effect.

**Legacy view (D13).**
- `<pre data-part="studio-scripts-legacy-code">` shows the code string, or the clipped JSON of a non-string value.
- Then `studioScriptsLegacyCode` and the same `studio-scripts-extra` notes.
- No chip is pressed. Lua and V2 switch with the ask; V1 does too while its chip shows.
- There is no LT and no editor button.

**Popup lifecycle (D4).**
- **Open** (Lua body, while editable):
  1. `ref = triggerRowRef(rows, 0)`; null means nothing happens.
  2. `effects = toPlainJson(rows[0].effect)`, a deep copy. The reason is I-S1: Studio holds no reference into the live list. The close's correctness does not depend on the copy: `buildLuaPopupClose` compares the row anchor (the canonical fingerprint of the whole row, `objectLists.ts:101`, `objectListOps.ts:242-251`) before the effects, so any in-place outside change refuses the close anyway (`triggerOps.ts:269-272`).
  3. `popup = {anchor: ref.anchor, effects, code}`.
  4. Set `popUpEditorStore.value = code`, `.mode = 'default'`, `.language = 'lua'`, `.open = true`.
- **Close watch:** a component `$effect` that reads only `popUpEditorStore.open` and `popup`. When `popup !== null` and the store is closed, it runs `untrack(() => { const text = popUpEditorStore.value; const open = popup; popup = null; run(buildLuaPopupClose(open, text, luaKey)) })`, so `run`'s reads of `holder`, `editable`, `service` and `DBState` add no dependency (E6, the `StudioRegexForm.svelte:119-122` pattern).
  - The builder returns unchanged on equal text, and the seam drops a no-op `objSet` (`objectListOps.ts:976-991`, `ownerHistory.svelte.ts:1040-1043`).
  - A refusal shows `studioScriptsChangedElsewhere` and drops the text (K9).
  - The shared `luaKey` merges a close within `COALESCE_MS` into typing.
- **Gone owner, unmount, another owner or kind:** the form is destroyed, because it is keyed by owner and a kind change leaves its branch. The effect is destroyed with it: Svelte 5.57.3 `destroy_effect` sets `DESTROYED`, and batch flushing skips such effects (inherited from Gate 1 r1, `effects.js:545`, `batch.js:292`). No later close reaches `run`. The global modal stays open and its text is dropped.

**Import (§3.10, MC-4111).**
- Import (`studio-scripts-import`, `import`) shows only in the `v2` body, while editable, not `readOnlyCopy`, and not `importing`.
- On tap:
  1. Take `headerAnchor = triggerRowRef(rows, 0)?.anchor` when the picker opens, and set `importing = true`. A `try/finally` resets `importing` on every exit: nothing picked, a refusal, an error, cancel, confirm, unmount (E8).
  2. `await selectSingleFile(['json'])` (`src/ts/util.ts:65`). Nothing picked: stop.
  3. **Post-picker guard:** if `destroyed` or `holder === undefined`, stop and write nothing (§3.10 step 1). `planImport` repeats it, so alone it is equivalent for writes (MSC14; the pair MSC14+ is killed).
  4. Parse with `parseTriggerImport(data)`: a UTF-8 decode and `JSON.parse` inside a try. Acceptance is classic's (`TriggerV2List.svelte:513-530`): an array whose every element is a non-null object with own `comment`, `type`, `conditions` and `effect`, where `conditions` and `effect` are arrays. Anything else, or an empty array (D-SC3-2), shows `studioScriptsImportNone` and writes nothing.
  5. **Row-0 precheck:** the live list is an array and `triggerRowRef(rows, 0)?.anchor === headerAnchor`. Otherwise show `studioScriptsChangedElsewhere` and write nothing (step 2).
  6. Read the flag now (step 3). If `lowLevel`, set `importAsk = {entries, headerAnchor}` and open `studio-scripts-import-confirm` with `studioScriptsImportAskTitle`, `studioScriptsImportAskBody(holder.name, n)` and `studioScriptsImportAskConfirm`; Cancel is focused. Otherwise plan at once.
  7. **Plan**, at confirm or at once: repeat step 3, then `run(buildImport(entries, headerAnchor))`. The builder rechecks the anchor and the V2 mode. On a landed result, `postToast` shows `studioScriptsImported(n)`.
- **Export** (`studio-scripts-export`, `export`) shows in the `v2` body on every view. It writes nothing:
  - it calls `downloadFile(`triggers-${Date.now()}.json`, triggerExportText(list))` through `globalApi.svelte`, as `StudioPresetBiasField.svelte:4` does (the definition is `src/ts/downloadFile.ts:44`);
  - a failure posts an error toast.

**Low Level status (§3.6).**
- `studio-scripts-lowlevel` shows `studioScriptsLowLevelOn` or `studioScriptsLowLevelOff` from `lowLevel`.
- The button `studio-scripts-lowlevel-change` (`studioScriptsLowLevelChange`) calls `selectStudioNode(selectionKey, 'advanced', null)`.
- There is no switch and no write. It shows in every body.

**CharacterJS (§3.9, MC-4113).** For a character only.
- **Gate:** `charjsShown(holder.virtualscript, DBState.db.showUnrecommended, latched)`. An `$effect` sets `latched` the first time the field is shown, for any reason. The latch lives until the form unmounts.
- **Field:** `LongTextField` with `part="studio-scripts-charjs"`, `mode="plain"`, `cbsAssist={false}`, label `charjs`.
- **Port:** reads `readStored(holder.virtualscript, 'text')`; writes `service.editText(owner, 'virtualscript', v, 'typing')`.
- **Notes:** a foreign value shows `studioModAdvValueForeign(read.foreign)`; Help shows `help.charjs`; `studioScriptsCharjsNote` follows. The field sits below the trigger body, in every body.

**States (§3.11).**
- **Not editable** (history loading, or another page holds the owner): `aria-busy="true"`; the chips and Import are disabled; the LT is read-only; the `historyBannerText` banner shows.
- **Shared copy:** read-only Lua LT or legacy text, the rows and the status line. No chip acts, and there is no Import and no CharacterJS. Export stays.
- **Changed elsewhere:** the views re-read live.
- **Owner gone:** the form unmounts with its sheets.

**Layout (§3.12).**
- One column, `mx-auto max-w-3xl`. The chips wrap, targets are `min-h-11`, and only theme tokens are used. There is no horizontal scroll.
- The V2 two-level layout belongs to SC-4.

**`StudioDetail.svelte`.**
- **Flags:**
  - `charScriptsFormLive = character && !restricted && !stub && kind === 'scripts'`, joined into `formLive` like `charHtmlFormLive`;
  - `moduleScriptsFormLive = openableModuleId !== null && !moduleLaterCopy && kind === 'scripts'`;
  - `moduleScriptsCopy = openableModuleId !== null && moduleLaterCopy && kind === 'scripts'`.
- **Both module flags join `moduleFormMounted`**, which drives the suppressions at `:330` (empty-kind line) and `:339` (`studio-detail-text`/`-truncated`). `charScriptsFormLive` joins both lists explicitly, like `charHtmlFormLive`.
- **Mounts:**
  - the character form inside the `formLive` branch, `{#key ownerKey}`, sharing the character chip;
  - the module form `{#key ownerKey}` with `StudioStatusChip ack={currentModuleAck()}`;
  - the copy `{#key ownerKey}` **without** a chip, as the S5 copy branch at `:405-410` has none.
- `studio-detail-readonly` is not reached for scripts.
- `studio-detail-classic` stays (K3).

## Expected files

| File | Change | Size (ESTIMATE) |
|---|---|---|
| `src/lib/Studio/StudioScriptsForm.svelte` | new | 450-600 |
| `src/lib/Studio/StudioScriptsConfirm.svelte` | new | 80-110 |
| `src/lib/Studio/StudioScriptsRows.svelte` | new; per-row JSON clipped at 2000 characters with `studioTruncated` | 60-90 |
| `src/lib/Studio/StudioDetail.svelte` | three flags, three mounts, the suppression lists | +25-40 |
| `src/lib/Studio/LongTextField.svelte` | `cbsAssist` prop (limits amended, F1 (b)) | +15-25 |
| `src/lib/Studio/LongTextFocus.svelte` | forward `cbsAssist` (O-A) | +3 |
| `src/ts/studio/scriptMode.ts` | comment only: `triggercode` reads as `lua` for classic parity, although the engine has no `triggercode` case and runs nothing for it | ±3 |
| `src/lang/en.ts` | 21 keys | +25 |
| `src/lang/{cn,de,es,ja,ko,vi,zh-Hant}.ts` | translator, same PR | +25 each (about 175) |
| new tests | listed below | 1,450-2,000 |
| amended tests | `StudioDetail.svelte.test.ts`, `StudioTree.svelte.test.ts` (census below) | ±80-120 |

Total about 2,350-3,200 lines. That is over the spec's 800-1,100 estimate because of the §10 test load and the prop; it is coherent, and no split is needed (Gate 1 E9).

`src/ts/themePack/areaParts.test.ts` is **unchanged**. Every `data-part` and every `LongTextField part=` is a literal (`areaParts.test.ts:44-60, 123-127`); an expression part would need an exact grant, so the plan forbids one.

## Invariants and compatibility

- **I-S1.** No `bind:` to a live trigger list or its objects. The popup text and its effects snapshot are plain copies. Every change is a builder step or `editText`.
- **T3 "offered in".** The switch offer is taken at ask time and the import anchor at picker open; neither is renewed.
- **The 3.6 reading** is raw truthiness of the live holder value. The form never writes `lowLevelAccess`, `showUnrecommended` or `showDeprecatedTriggerV1` (MC-4043).
- **What runs is labelled.** The Lua and legacy views always show the extra notes when extras exist, and say those extras still run.
- **Text only.** No SC-3 file uses `{@html}`.
- **E4 gate.** The `v2` and `v1` branches require an editor-readable row 0.
- **`cbsAssist` defaults to `true`,** so every existing `LongTextField` and `LongTextFocus` use renders exactly as before.
- **No persisted shape changes.** Values come from the SC-2a/SC-2b-pinned builders (MC-175/223/350); there is no history-core change.
- **Theme packs (MC-3638).** Ordinary `studio-*` parts only.

## Acceptance scenarios

| # | Scenario | Covered by |
|---|---|---|
| A1 | Mounts and suppression | T-MOUNT, T-SHARED, T-BUSY |
| A2 | Mode switch | TS15 UI |
| A3 | Lua view, typing and popup | TS9-F, TS27, T-STALE |
| A4 | Legacy view | TS36 |
| A5 | Extra notes | TS37 (b), Lua and legacy |
| A6 | E-a, E-a′ and the E4 gate | TS18 |
| A7 | Low Level status | TS17 status |
| A8 | Import and export | TS19, T-EXP |
| A9 | CharacterJS | TS6 |
| A10 | Gone owner | TS30 |
| A11 | History routes | TS20, TS23, TS24, panel |
| A12 | Display safety and no execution | TS25 slice, TS26 |
| A13 | `.bin` round trip | TS22 |
| A14 | Parts and locales | TS28, TS29 |
| A15 | The `cbsAssist` prop | T-LT |
| A16 | Existing-test census | T-CENSUS |

## Required tests

**Bases.**
- **B0:** `origin/main` a871717dd (SC-2b merged), unmodified.
- **B1:** B0 plus a stub `StudioScriptsForm.svelte` that renders only `<section data-part="studio-scripts-form"></section>`, mounted by the real SC-3 `StudioDetail` change. This is spec §9's "stub that returns nothing".

Every R is **DESIGNED, NOT DEMONSTRATED** until the build shows its failure on the named base.

**Fixtures (MC-329).**
- Characters come from `createBlankChar` after `characterFormatUpdate`. Templates come from `triggerTemplates.ts`; lists from `triggerOpsFixtures.test-helpers.ts`.
- Crafted lists go through `importCharacterProcess(cardWith(...))`, each with a provenance cell in FX-S:
  - `NON_OBJECT_X` and `NO_EFFECT`;
  - a `triggercode` list with extras;
  - a V2 list whose row 0 lacks `conditions`;
  - a **non-array** `triggerscript`, `cardWith('x')`. The decoder keeps it raw unless nullish (`characterCards.ts:1816`; E3). It falls back to synthetic only if the decoder refuses it, and the row then says so.
  - flag cards with `lowLevelAccess` `1`, `"true"` and `"false"` (kept raw, `characterCards.ts:1830`).
- `virtualscript` is synthetic, because the decoder writes `''` (`characterCards.ts:1819`); its rows say so.
- Modules go through the module import decoder plus `applyModulePlacement`, as `triggerOps.module.svelte.test.ts` does.
- The import file is `JSON.stringify(list.slice(1), null, 2)`, the bytes classic's export writes.

**New tests.** 29 rows, COMPLETE.

| Id | Scenario | Class | Base and expected failure | Fixture |
|---|---|---|---|---|
| T-MOUNT | `StudioDetail.scripts.svelte.test.ts`:<ul><li>Character `scripts` kind: the form mounts, on an empty list too. `studio-detail-text`, `-readonly` and the empty-kind line are absent; the classic link is present; the chip shows.</li><li>Module: the form and the module chip.</li><li>Later copy: the read-only form with no chip, no acting chips, no Import and no CharacterJS.</li><li>Private, stub and group: no form.</li><li>A module has no `studio-scripts-charjs`.</li></ul> | R | B0: `studio-scripts-form` is null and `studio-detail-text` is present | `createBlankChar`; module decoder; a shared-id pair as in `StudioDetail.svelte.test.ts` T30e |
| TS15-UI | `StudioScriptsForm.modes.svelte.test.ts`. Non-empty V2, tap Lua: the sheet shows count n, Cancel is first and `document.activeElement`, and Cancel writes nothing. Confirm is exactly one step; all its removes carry span `list`; one `list` item is listed; undo restores the bytes. An outside append, or an outside in-place edit of one row, while the sheet is open: confirm writes nothing and shows `studioScriptsChangedElsewhere`. An empty character list and an absent module list, Lua and V2: no sheet, one untagged step, nothing listed; undo gives `[]`, or no property. V1 on an empty list writes nothing; on an empty list the V1 chip shows and is pressed. Tapping the pressed chip (V2, Lua, non-empty V1) writes nothing and asks nothing. `NON_OBJECT_X`: the chips refuse with `studioScriptsUnreadableBlocks`. `NO_EFFECT`: the switch is offered, and item D holds the row unchanged. Non-array list: the chips refuse with UnreadableBlocks. | R | B1: no chips | templates; card decoder for the crafted lists, `cardWith('x')` included; the test sets `showDeprecatedTriggerV1` |
| TS9-F | `StudioScriptsForm.lua.svelte.test.ts`. Two inputs within `COALESCE_MS` are one step, with one mark per landed write; undo restores the code. With `LUA_EXTRAS`, unknown keys, the per-trigger `lowLevelAccess`, the extra effect and the extra row all survive. | R | B1: no LT | `LUA_EXTRAS` through the decoder |
| T-LT-S | `StudioScriptsForm.lua` (allowed under F1 (b)). Inside `studio-scripts-lua` and `studio-scripts-charjs` there is no `studio-lt-tokens` and no `studio-lt-braces`. Typing `{{` opens no `MacroPicker`. Ctrl+Shift+Space opens no `MacroSheet`. The focus layer (Ctrl+E) shows none of the three either. | R | B0 plus the SC-3 form without the prop (`cbsAssist` unknown): the chip and braces render, so the absence assertions fail | Lua template; synthetic `virtualscript` |
| TS27 | Popup:<ul><li>It opens with language `lua` and the code.</li><li>A changed close is one step that merges with typing within `COALESCE_MS`; undo restores the code from before typing.</li><li>Row 0 replaced while open (a classic-style assignment of a new Lua row with other code): refused with `studioScriptsChangedElsewhere`; nothing is written.</li><li>An in-place outside push of a `setvar` into `row0.effect` while open: refused; the pushed effect is kept.</li></ul> | R | B1: no editor button | Lua template |
| TS27-U | An unchanged popup close lands no step. It holds at form level through SC-2b (`triggerOps.ts:265`) and the seam (`objectListOps.ts:976-991`). | C | passes on B1's route and after (MS31 is equivalent) | Lua template |
| TS36 | `StudioScriptsForm.modes`. A legacy list shows `studio-scripts-legacy-code` with the code as text, and `studioScriptsLegacyCode`; there is no `studio-scripts-lua`. With extras, the `studio-scripts-extra` notes show. No chip is `aria-pressed`. Lua and V2 each open the ask, and confirm switches. V1 is hidden until `showDeprecatedTriggerV1` is set, then asks. | R | B1 | card decoder `triggercode` list, with a provenance cell |
| TS37b-S | Product: view (Lua, legacy) × extra rows (0, 2) × extra row-0 effects (0, 1). The note shows exactly when extras exist. Its text contains "still run" (en) and equals the language function output for n. Skipped by name: the every-trigger marker and the effect-row cells (no rows in these views; SC-4, SC-11). | R | B1 | card decoder |
| TS18 | <ul><li>`NON_OBJECT_X`: exactly one `studio-scripts-unreadable-row` with the note; the other row is ordinary; no `studio-scripts-unreadable`.</li><li>`NO_EFFECT` as a single row: the whole-list view shows, and the switch is offered.</li><li>A V2 list whose row 0 lacks `conditions`: `studio-scripts-unreadable` shows, with no Import and no interim rows. A Lua row 0 without `conditions`: no LT.</li><li>`cardWith('x')`: inert, and every chip is refused.</li><li>CharacterJS and 배경 HTML edits leave the trigger bytes unchanged.</li></ul> | R | B1 | card decoder throughout |
| TS17-S | `StudioScriptsForm.header.svelte.test.ts` (E10). The status line reads on for character `true`, `1`, `"true"` and `"false"`, and for module `1`. It reads off for `false`, `0` and absent. The Change button selects `{selectionKey, 'advanced', null}`; `DBState` and history are unchanged. | R | B1 | flag cards through the decoder; module decoder |
| TS19 | `StudioScriptsForm.import.svelte.test.ts`.<br>(1) Flag on: the sheet shows name and n. Cancel writes nothing. Confirm is one step of n inserts, label `import`, and toast `studioScriptsImported(n)`.<br>(2) Flag off: no sheet, one step.<br>(3) Character flag `1`: asks.<br>(4) The flag turned on while the picker promise is pending: asks.<br>(5) Row 0 changed outside during the picker (its `comment` set, the mode still V2), flag off: nothing is written; `studioScriptsChangedElsewhere`.<br>(6) The list switched to Lua, or emptied, during the picker and during the confirm: nothing is written; ChangedElsewhere.<br>(7) `[valid, {comment:'x'}]`, a non-array, bad JSON and `[]`: nothing is written; `studioScriptsImportNone`.<br>(8) **F3a:** the character deleted while the picker is pending, flag off and flag on: no sheet, no step, bytes unchanged.<br>(9) **F3b:** another kind of the same character selected while the picker is pending, flag off: no step, bytes unchanged (mounted through `StudioDetail`).<br>(10) A double tap opens one picker. `importing` resets after cancel, a refusal and an error (E8).<br>(11) Import is absent in the Lua, V1 and empty bodies and on a copy. | R | B1 | classic export bytes of a V2 template list; flag cards |
| T-EXP | Export calls `downloadFile` with a name matching `/^triggers-\d+\.json$/` and the text `JSON.stringify(list.slice(1), null, 2)`. It lands no step. | R | B1 | a V2 list with two events |
| TS6 | `StudioScriptsForm.charjs.svelte.test.ts`.<ul><li>Hidden for `''` and absent while the setting is off; in each of those cells `DBState.db.showUnrecommended` is still absent or false (E4).</li><li>Shown for `'x'`, for a foreign `5` and `{}`, and for `''` with `showUnrecommended` on.</li><li>An edit is one step; undo restores.</li><li>Foreign `5`: the note shows, the first edit writes a string, and undo writes `5` back.</li><li>Clearing `'x'` to `''` with the setting off keeps the field mounted, and `showUnrecommended` stays unchanged.</li><li>After an edit, header Undo leaves focus on `[data-part="studio-scripts-form"] [data-part="studio-scripts-charjs"]` (carry-over (c)).</li></ul> | R | B1: no field | synthetic `virtualscript`, said so |
| TS30-S | `StudioDetail.scripts`. Delete the character while the mode sheet is open, then while the import sheet is open, then while the popup is open; also select another kind with the popup open and then close it. Each writes nothing, and the bytes are unchanged. The same for a removed module. | C | the sheets are children of the form, and the popup watch is a destroyed component effect: these hold on any implementation that mounts the form (MSC4 is equivalent) | character, module |
| TS20 | Flag-on module: `buildEventDelete` through the service, then header Undo, lands with no risky or confirm sheet; a Lua edit's undo also asks nothing | C | passes on B0/B1 (vacuous) and after | a module replace-imported with the flag on |
| TS23-F | Two Lua edits through the form, `COALESCE_MS` apart are two steps but one trigger journal entry (the journal tail-merges same-field edits), so the restore sheet line reads `studioScriptRestoreLine(1)`; a mode switch plus a Lua edit reads `studioScriptRestoreLine(2)`. Restoring returns the visit-start bytes. An outside change refuses only the scripts line. | R | B1: no form route | 25,000-character Lua |
| TS23-J | E7: 500 `buildLuaEdit` steps through the service, more than `COALESCE_MS` apart on `createFakeClock`, leave one trigger journal entry. SC-0's `ownerHistory.triggerJournal.svelte.test.ts` TS23j covers list separation, not this count. | C | the tail-merge is SC-0's; passes on B0 | 25,000-character Lua |
| TS24-F | A real merge commit on a `trigger/` effect text, then a Lua step through the form: revert is refused with `studioScriptRevertMixed` | C | rule from SC-0 (TS24m); passes on B0 with a builder-made step | merge on a V2 effect value |
| T-PANEL | The History panel lists `studioScriptStep.Lua()` after typing and `Replace(<label>)` after a switch | C | passes on B0 with builder steps | templates |
| T-LOGIC | `StudioScriptsForm.logic.test.ts` (node). `scriptsBodyOf` on every predicate row; `lowLevelOn`; `charjsShown`; `parseTriggerImport` (acceptance, own-property, a `null` element, an array element); `triggerExportText`; `scriptsRefusalText` for each `refusal()` kind, each `obj` kind and the service reasons. | R | B1 stub exports return null/`{}` | inline |
| TS25-S | `StudioScriptsForm.display.svelte.test.ts` (`// @vitest-environment jsdom` first). `<img src=x onerror=…>`, `<script>` and `"><svg onload=…>` go into Lua code, legacy code, CharacterJS, an interim row name, an unreadable row's JSON and the import-ask owner name. No `img`, `script` or `svg` element appears, and the text is present verbatim. No sanitizer runs here; the MC-239 falsification is MS26-S. | R | B1; MS26-S makes it fail | card decoder |
| TS26 | Mount, typing, popup, switch, import, export and CharacterJS call none of `runTrigger` (`triggers.ts:1110`), `runScripted` (`scriptings.ts:188`) or wasmoon `LuaFactory` (spies) | C | passes before and after | all bodies |
| TS22 | `StudioScriptsForm.bin.svelte.test.ts` (the `regexBinRoundTrip.svelte.test.ts` precedent). A Lua edit, a switch, an import and a CharacterJS edit through the form round-trip a `.bin` byte-equal. | C | passes before (builder-made) and after | existing harness |
| TS28 | `StudioScriptsForm.parts.test.ts` (node, `?raw`). The 27 §8 names are literals in the three new files, no other `studio-scripts-*` name is rendered, and `areaParts.test.ts` passes unchanged. | C | passes after the parts exist; not a reproducer | — |
| TS29 | `src/lang/localeParity.test.ts` with the 21 keys in all 8 locales | C | — | — |
| FX-S | `StudioScriptsForm.cardFixture.test.ts` (FX1 style). Each new crafted list and flag card comes out of `importCharacterProcess` deep-equal; the flag stays raw, and `'x'` stays raw. | C | passes before and after | `cardWith` |
| T-SHARED | Later copy: the Lua text is read-only, export works, and nothing writes (no step, no mark) | R | B0: text view only | shared-id pair |
| T-BUSY | History loading: `aria-busy`; the chips and Import are disabled; the LT is read-only; a chip tap writes nothing | R | B1 | service not ready |
| T-STALE | A character object replaced from outside: the LT shows the new code while unfocused, and the next keystroke lands on the live object | R | B1 | Lua template |

**T-LT: tests for the prop.** File `src/lib/Studio/LongTextField.cbsAssist.svelte.test.ts` (jsdom). `requestTokens` (`ts/studio/longText/tokenService`) is mocked; the macro index loader is stubbed.

| Id | Scenario | Class | Base and expected failure |
|---|---|---|---|
| T-LT1 | Without the prop: the field renders `studio-lt-tokens`; a count requested while focused calls `requestTokens`; `studio-lt-braces` renders and opens `MacroSheet`; Ctrl+Shift+Space opens it; typing `{{` opens `MacroPicker`; the focus layer's nested field renders the chip and braces | C (default unchanged) | passes on B0 and after |
| T-LT2 | `cbsAssist={false}`: none of the chip, `requestTokens`, braces, sheet (button or shortcut) or picker appear; `aria-describedby` never names the chip id; the same holds in the focus layer (Ctrl+E) | R | B0: the prop is ignored, so the chip and braces render (an assertion failure, not an import failure) |
| T-LT3 | `cbsAssist={false}`: typing still writes through the port exactly as without the prop (one `write` per input; same `onresult`), and find (`studio-lt-find`) and the focus layer still open | C | passes on B0 (prop ignored) and after |

No test asserts the chip's absence on any other field.

**Existing-test census (T-CENSUS, F4).**

*Method.* These Greps ran at a871717dd:
1. `scripts|triggerscript|luaOf|trigger:` over `src/lib/Studio/*.test.ts`;
2. `kind: 'scripts'|, 'scripts'[,)]|/scripts:0` over `src/**/*.test.ts`: 13 files. The 11 under `src/ts/` mount neither `StudioDetail` nor `StudioScreen` (Grep `StudioDetail|StudioScreen|mount\(` over them: 0 matches);
3. `/scripts[`'")]` over `src/**/*.test.ts`, excluding `process/scripts` imports: one hit, `StudioTree.svelte.test.ts:201`.

The census is COMPLETE for these patterns. A file that reaches the scripts kind by another route would surface in the run of the affected files; the coder reports any extra failure rather than amending it silently.

| File:line | Cell | After SC-3 | Disposition |
|---|---|---|---|
| `StudioDetail.svelte.test.ts:171-205` | 4d "item text is plain text", all 4 tests (`scriptsTarget`, `luaOf`) | `studio-detail-text` is suppressed (and `luaOf` rows lack `conditions`, so the form shows the whole-list view) | **Move, keeping every assertion:** markup renders as characters, with no `img`, no `b` and the probe unset; no truncated notice; 2500 characters are clipped to 2000 with `studioTruncated(2000)`; exactly 2000 are shown whole; the cut never splits a surrogate pair. The new vehicle is the active preset's **`toggles`** kind, with `makePreset('P0', { toggles: TEXT })` and `activePreset: 0` as in the `:477` cell, target `ownerItem('preset','0','toggles','0/toggles:0')`. The item text is `preset.toggles` whole (`itemText.ts` `presetText`), and with no pinned id the builder does not mount (`StudioDetail.svelte:163, 339`). This vehicle is INFERRED from source and the `:477` cell. The coder runs the moved suite on B0 first (C on both bases). Fallback vehicle: a later copy of a shared module id on `toggles` (`:162` excludes later copies from the builder). The comment at `:112` is rewritten to name the new vehicle. |
| `:245-269` | `test.each` "%s shows its text", `scripts` case | breaks: no text view, no read-only note | Remove `scripts` from `cases` and add a scripts branch like the `html` branch: the form is present, `studio-detail-text` and `-readonly` are absent, **the classic link is present** (K3) |
| `:285-290` | "a trigger list that is not Lua shows its definition as text" | breaks | Retarget to "a V2 list mounts the scripts form with its event names as interim rows, and no text view". Reason: the text view no longer serves scripts. |
| `:322-328` | "reading the text writes nothing" | expected to pass: the form writes nothing on mount | Keep. Rename to "opening the scripts kind writes nothing", with its assertion unchanged. If the history stub lacks a method the form calls on mount, add the stub method; never weaken the assertion. |
| `:348-366` | "a resident module %s shows its text" (only case `scripts`) | breaks | Retarget: the module scripts kind mounts the form, the `studio-scripts-lua` textarea value is `module-lua`, and `studio-detail-text` is null |
| `:757-767` | "other kinds of the character and the bare character keep the read-only note and have no form" | breaks: the form, the chip and `useOwner` | **Retire**, with the reason in the PR body. After SC-3, no kind of a loaded character lacks a form. The bare-character half (no kind) is already covered by `:605` "an owner with nothing chosen shows its name and the read-only note". T-MOUNT covers the scripts half. |
| `StudioTree.svelte.test.ts:193-204` | "choosing the Basic info row and the Scripts row in the tree shows their text", scripts half (`detailText()` contains `v2Header`) | breaks | Keep the Basic half. Retarget the Scripts half: clicking `k:…/scripts` mounts `studio-scripts-form`, and the detail text no longer contains `DESC-TEXT` |
| `Studio.noWrite.svelte.test.ts` (fixture `:154`, a visit that opens every item) | whole-visit no-write guard | expected to pass; it now also covers the scripts form | Unchanged. A failure is a real defect, not a harness issue. |
| `StudioDetail.moduleForm.svelte.test.ts:473, 507, 534, 549, 563` | publish assertions on the module `scripts` kind | expected to pass: publishing stays in `StudioDetail` | Unchanged; only harness mocks may be added if an import of the form needs them |
| `StudioScreen.moduleHistory.svelte.test.ts:251-264` | the module stays the history owner on `scripts` | expected to pass | Unchanged (mocks only) |

## Mutants to kill

Run in a scratch copy under %TEMP%, never in the worktree. One rule each. The table has **39 rows** (20 spec-derived, 13 own form mutants, 6 prop mutants), COMPLETE.

| # | Mutant | Rule broken | Test that must fail |
|---|---|---|---|
| 1 | MS15b: `lowLevel = holder.lowLevelAccess === true` (strict boolean, which is what the registry reader plus `engineOn` yields) | 3.6 raw truthiness | TS17-S (character `1`, `"true"`, `"false"`), TS19 (3) |
| 2 | MS16: the Change button also writes `lowLevelAccess` | single editor | TS17-S |
| 3 | MS19a: asks on an empty list | D3 | TS15-UI empty cells |
| 4 | MS19b: never asks | D3 | TS15-UI ask cell |
| 5 | MS20: import ignores the flag | MC-4111 | TS19 (1) |
| 6 | MS21: import keeps the accepted elements of a mixed file | classic acceptance | TS19 (7), T-LOGIC |
| 7 | MS26-S: `{@html}` on the legacy code or a row name | text only | TS25-S |
| 8 | MS30a: CharacterJS writes `showUnrecommended = true` | MC-4043 | TS6 setting-off cells |
| 9 | MS30b: the gate tests `typeof === 'string' && !== ''` | classic truthy gate | TS6 (`5`, `{}`) |
| 10 | MS30c: no latch | D12 | TS6 clear cell |
| 11 | MS32a: one bad row (not row 0) renders the whole-list view | E-a | TS18 |
| 12 | MS32b: a bad row renders as an ordinary row | E-a | TS18 |
| 13 | MS38: the switch offer is recomputed at confirm | `isWarnedList` exactness | TS15-UI changed-while-open |
| 14 | MS39: the flag is read at picker open | MC-4111 timing | TS19 (4) |
| 15 | MS40b: the popup close plans with `buildLuaEdit(text)` against live | open-time `before` | TS27 row-0-replaced and in-place cells |
| 16 | MS47: the V1 chip is hidden on an empty list | classic `v1Enabled` | TS15-UI |
| 17 | MS50: a `triggercode` list renders the Lua LT | D13 | TS36 |
| 18 | MS55: the import anchor is taken after the parse | 3.10 step 2 | TS19 (5) |
| 19 | MS57: the extra notes omit "still run" | what runs is labelled | TS36, TS37b-S |
| 20 | MS61 (legacy half): the legacy view hides the extra notes | R3-3 | TS36, TS37b-S |
| 21 | MSC1: `scriptsBodyOf` drops the row-0 editor-readable test | E4 gate | TS18, T-LOGIC |
| 22 | MSC2: `changedElsewhere` is mapped to the generic precondition text | refusal surfacing | TS27, TS19 (5), T-LOGIC |
| 23 | MSC3: `unreadable` is mapped to ChangedElsewhere | refusal surfacing | TS15-UI non-array, T-LOGIC |
| 24 | MSC5: the Lua `write` assigns the live code directly | I-S1 | TS9-F |
| 25 | MSC6: export writes the whole list | classic export shape | T-EXP |
| 26 | MSC7: `StudioDetail` keeps `studio-detail-text` while the form is mounted | §3.1 | T-MOUNT |
| 27 | MSC8: CharacterJS renders for a module | character only | T-MOUNT |
| 28 | MSC9: the pressed chip opens the ask | R5-E1 | TS15-UI |
| 29 | MSC10: the pressed chip comes from `scriptModeOf`, so a legacy list presses Lua | D13 | TS36 |
| 30 | MSC11: OK is focused first in the mode sheet | Cancel first and focused | TS15-UI |
| 31 | MSC12: the CharacterJS part is renamed (`studio-scripts-js`) | the FIELD_PRESENTATION focus target | TS6 focus cell |
| 32 | MSC13: Import shows outside the `v2` body or on a copy | 3.10 scope | TS19 (11), T-SHARED |
| 33 | MSC14: the import skips the post-picker `destroyed`/`holder` check (step 3) | 3.10 step 1 (F3) | Equivalent alone (`planImport` repeats the check); MSC14+ (both checks removed) is killed by TS19 (8) unmount and (9) |
| 34 | MLT1: `cbsAssist` is ignored for the chip (`LongTextTokens` renders, or `requestTokens` is called) | prop contract | T-LT2, T-LT-S |
| 35 | MLT2: ignored for the braces button and Ctrl+Shift+Space | prop contract | T-LT2, T-LT-S |
| 36 | MLT3: ignored for the `{{` picker | prop contract | T-LT2, T-LT-S |
| 37 | MLT4: `LongTextField` does not pass `cbsAssist` to `LongTextFocus`, or `LongTextFocus` does not forward it | prop contract | T-LT2 focus-layer cell, T-LT-S |
| 38 | MLT5: the default is flipped to `false` | default unchanged | T-LT1 |
| 39 | MLT6: the Lua field or the CharacterJS field omits `cbsAssist={false}` | spec 3.2 and 3.9 "no token chip" | T-LT-S |

**Equivalent mutants (3, not counted above), each with its reason:**
- **MS31**, an unchanged popup close that commits. `buildLuaPopupClose` returns unchanged on equal text (`triggerOps.ts:265`), and the seam drops a no-op `objSet` and maps it to `{ok:true, unchanged:true}` with no step (`objectListOps.ts:976-991`; `ownerHistory.svelte.ts:1040-1043`). No form-level change produces a step. TS27-U stays as a guard.
- **MS40a**, the popup keeping a live `effect` reference. The close compares the open-time row anchor first (`triggerOps.ts:269-272`), and the anchor is the whole-row fingerprint (`objectLists.ts:101`), so an in-place push refuses the close anyway. The deep copy is kept for I-S1. The in-place cell stays and kills MS40b.
- **MSC4 (version 1)**, `onDestroy` leaving `popup` pending. The close watch is a component `$effect`, destroyed with the form; Svelte 5.57.3 skips destroyed effects (Gate 1 r1 trace). So the TS30-S popup cells are C.

## Risks and trade-offs

- **R1. Interim V2/V1 bodies (D-SC3-1).** Until SC-4/SC-11 these bodies show names only.
  - Row 0's extra effects are not labelled until SC-4's header note (F24).
  - The old JSON text view is gone; the classic link remains (K3, MC-089, `main` only).
  - Alternative: keep `studio-detail-text` for `v2`/`v1`. That moves body logic into `StudioDetail` and leaves `studio-scripts-unreadable-row` unrendered until SC-4, against §8.
- **R2. The global popup can be reopened** by another field while this one is pending. The `popup` token makes the take happen once. Simultaneous openers are classic's existing behaviour.
- **R3. Non-string Lua code** reads as `''`. The first keystroke writes a string, and undo restores the old value through the builder's `before`. No foreign note is shown for it.
- **R4. Size.** Interim rows are names only, and unreadable-row JSON is clipped at 2000 characters. The import parse is synchronous, as in classic and S6.
- **R5. `aria-describedby`** for the CharacterJS and Lua notes shares carry-over (e)'s gap: `LongTextField` has no describedby prop. It is deferred with (e) to SC-12.
- **R6. The prop touches a shared field.** The default-on design and T-LT1/T-LT3 guard every other use. The prop changes no write path.

## Finding dispositions (Gate 1 round 1)

| Finding | Disposition |
|---|---|
| F1 plain mode keeps the chip, braces and picker | **ADDRESSED.** The orchestrator chose option (b). SC-3's limits gain `LongTextField.svelte` with the `cbsAssist` prop, which is display-only and on by default. The Lua and CharacterJS fields pass `false`. T-LT1 to T-LT3, T-LT-S and MLT1 to MLT6 cover it. The false premise is corrected (Premises). Also needed: `LongTextFocus.svelte` forwarding (O-A). `StudioCharacterHtmlForm.svelte` is untouched, so (d) and (e) stay deferred to SC-12, where the same prop serves (d). |
| F2 MS15b, MS31, MS40a and MSC4 misdefined or equivalent | **ADDRESSED.** MS15b is redefined as the strict-boolean reading (row 1). MS31, MS40a and MSC4 are marked equivalent with reasons. The TS27 unchanged-close cell becomes TS27-U (C). TS30-S becomes C. The deep-copy rationale is restated as I-S1. |
| F3 TS19 owner-gone and unmount during the picker | **ADDRESSED.** TS19 (8) covers the character deleted, flag off and on. TS19 (9) covers another kind selected through `StudioDetail`. MSC14 is equivalent alone; MSC14+ (both checks removed) is killed by (8) and (9). |
| F4 existing-test census | **ADDRESSED.** The T-CENSUS table lists 10 rows over 5 files. The 4d suite moves to the active preset's `toggles` kind with every assertion kept, and has a fallback vehicle. The `:757` cell is retired with its reason; the other breaking cells are retargeted. |
| E1 mutant row count | **ADDRESSED.** The table is recounted: 39 kill rows plus 3 equivalent. |
| E2 citations | **ADDRESSED.** `characterCards.ts:1816/1819/1830`, `util.ts:65` and `downloadFile.ts:44` are re-read at the snapshot. |
| E3 the non-array producer | **ADDRESSED.** `cardWith('x')` through the decoder, with an FX-S provenance cell. |
| E4 MS30a assertion placement | **ADDRESSED.** TS6 setting-off cells assert that `showUnrecommended` is unchanged. |
| E5 mount wording | **ADDRESSED.** Both module flags join `moduleFormMounted`, and the copy mount has no chip. |
| E6 `untrack` in the close watch | **ADDRESSED** (Popup lifecycle). |
| E7 the TS23 journal half | **ADDRESSED.** SC-0's TS23j does not cover the 500-write count, so TS23-J is added (C). |
| E8 the `importing` lifecycle | **ADDRESSED.** Import is disabled while importing and reset in `finally`; TS19 (10). |
| E9 size arithmetic | **ADDRESSED** (Expected files totals). |
| E10 test file placement | **ADDRESSED.** TS17-S moves to `StudioScriptsForm.header.svelte.test.ts`. |

## Premises

| Premise | Status |
|---|---|
| Plain mode gates only the preview, the overlay and `runOverlay` (`LongTextField.svelte:157, 215, 260`). The chip (`:744`, `requestCount` `:307-322`), the braces button (`:745-754`), the Ctrl+Shift+Space sheet (`:482-486`) and the `{{` picker (`triggerAtCaret` `:364-371`) have no mode guard. `LongTextFocus.svelte:246-266` nests a second `LongTextField` that is passed `kind`/`mode` but no other display flag. | REOPENED. Version 1's premise was FALSE (Gate 1 F1). |
| `triggerOps.ts` exports, the `refusal()` kinds and the caller read order (`:11-25, 35-136`); `buildImport` has no acceptance check (`:315-329`); `buildLuaPopupClose` returns unchanged on equal text and checks the anchor before the effects (`:263-282`) | REOPENED |
| The trigger anchor is the whole-row fingerprint (`objectLists.ts:101`, `objectListOps.ts:242-251`); the seam drops no-op `objSet`s (`:976-991`) | INHERITED from Gate 1 r1 (source trace) |
| Svelte 5.57.3 destroys component effects on unmount and skips them in flushes (`effects.js:545`, `batch.js:292`) | INHERITED from Gate 1 r1 (resolved `node_modules` trace) |
| `readStored(raw,'bool')` reads any non-boolean JSON value by `Boolean` (`moduleNamespaceNotes.ts:31-33`); the registry `readHeld` without `keepForeign` reads `1` as absent (`studioSetters.ts:145`); `engineOn` reads absent as off (`riskyFlags.ts:49-51`) | INHERITED from Gate 1 r1 |
| `scriptMode.ts` predicates and the wrong `scriptModeOf` comment (`:12-22`) | REOPENED |
| `FIELD_PRESENTATION.virtualscript` focus (`fieldRegistry.ts:346`); `historyFocus.ts:123-129`; `LongTextField.svelte:790` puts `data-part={part}` on the textarea | REOPENED. Carry-over (c) needs no registry edit. |
| `areaParts.test.ts` accepts literal Studio parts and literal `part=` (`:44-60, 123-127`) | REOPENED |
| `StudioDetail` flags, suppressions, copy branch without a chip, classic link (`StudioDetail.svelte:150-180, 330-344, 372-471, 405-410`) | REOPENED |
| An unpinned preset's `toggles` kind still shows `studio-detail-text` after SC-3 (`StudioDetail.svelte:163, 339`; `itemText.ts` `presetText`; the test cell at `:477` shows the same preset's regex text) | INFERRED. The coder confirms it on B0 before moving the suite. |
| Classic import acceptance and export shape (`TriggerV2List.svelte:505-542, 2564-2572`); classic chips, ask and `v1Enabled` (`TriggerList.svelte:18-92`) | REOPENED |
| Card decoder: `triggerscript` raw unless nullish (`characterCards.ts:1816`), `virtualscript: ''` (`:1819`), `lowLevelAccess` raw (`:1830`) | REOPENED |
| `studioRefusalModuleSharedId` is absent from `en.ts`; the S5 copy uses `studio-module-shared-copy` / `studioModuleSharedIdCopy` | REOPENED (Grep: 0 matches) |
| `selectSingleFile` (`util.ts:65`), `downloadFile` (`downloadFile.ts:44`, imported through `globalApi.svelte`), `openURL` (`globalApi.svelte.ts:2310`), `FORK_WIKI_LUA_SCRIPTING_URL` (`forkWikiLinks.ts:5`), `selectStudioNode` (`studioScreen.svelte.ts:455`), `requestTokens` (`longText/tokenService`) | REOPENED |
| SC-0's journal test covers list separation only (`ownerHistory.triggerJournal.svelte.test.ts` TS23j, TS24m) | REOPENED |
| The engine reads the flag by raw truthiness | INHERITED (spec §0) |
| The 21 key texts | INHERITED (spec §6). The count (21) is REOPENED. |

## Locale keys (21 new in `en.ts`; texts verbatim from spec §6)

`studioScriptsModeLabel` (the chip group's label), `studioScriptsModeEmpty`, `studioScriptsModeAskTitle`, `studioScriptsModeAskBody(n)` (plural), `studioScriptsModeAskConfirm`, `studioScriptsLowLevelOn`, `studioScriptsLowLevelOff`, `studioScriptsLowLevelChange`, `studioScriptsLuaEditor`, `studioScriptsExtraRows(n)`, `studioScriptsExtraEffects(n)`, `studioScriptsLegacyCode`, `studioScriptsUnreadable`, `studioScriptsUnreadableRow`, `studioScriptsChangedElsewhere`, `studioScriptsImportAskTitle`, `studioScriptsImportAskBody(name, n)`, `studioScriptsImportAskConfirm`, `studioScriptsImported(n)`, `studioScriptsImportNone`, `studioScriptsCharjsNote`.

**Reused keys** (the coder checks each exists): `studioScriptLua`, `studioScriptV2` and `studioScriptV1` (the chip labels), `studioScriptsUnreadableBlocks`, `studioScriptsModeWouldChange`, `triggerScript`, `helpBlock`, `charjs`, `help.charjs`, `triggerV1Warning`, `sidebarUi.unnamedTrigger`, `import`, `export`, `cancel`, `studioModAdvValueForeign`, `studioTruncated`, `studioModuleSharedIdCopy`. The prop adds no key.

**Locales.** The translator writes the 7 non-English locales in this PR (MC-058). localeParity must pass before Gate 2.

## Open items

- **O-A (orchestrator, before implementation; a technical prerequisite under MC-091).** Amend SC-3's limits to add `src/lib/Studio/LongTextFocus.svelte`. Its nested field must receive `cbsAssist`, or the full-screen layer of the Lua and CharacterJS fields shows the chip, the braces and the picker again. The change is two to three lines: one optional prop, passed through.
  - If refused, the fallback is that `cbsAssist={false}` also hides `studio-lt-focus` and Ctrl+E. That loses find and full-screen for these fields, so it is not recommended.
- **O-B (spec owner leftovers).**
  - §3.1 and §6 cite the non-existent `studioRefusalModuleSharedId`. The plan follows S5's shipped copy view.
  - TS36's fixture note says "synthetic", but the decoder keeps `triggercode` rows.
  - TS15 and TS18 call non-array lists synthetic, but the decoder keeps them raw.
  - §10 PR-C says "pending rows" for the interim bodies; D-SC3-1 is the reading taken.
  - §3.2's "no token chip" is now delivered by `cbsAssist`. SC-12 can apply the same prop to the 배경 HTML form, which closes (d) and MC-4184.
- **Design defaults Gate 1 may veto (no maintainer question):**
  - D-SC3-1: the interim bodies (R1);
  - D-SC3-2: an empty-array import shows `studioScriptsImportNone`;
  - D-SC3-3: Export stays available on a copy and while history loads.
- **Grants.** No `areaParts.test.ts` grant is needed. `LongTextField.svelte` (granted by the orchestrator's F1 decision) and `LongTextFocus.svelte` (O-A) are ordinary in-worktree app files for the coder.
- **Artifacts.** Only this file. No repository file was written.
