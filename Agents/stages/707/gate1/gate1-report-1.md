[REJECT]

# Gate 1, #707 spec revision 4 (PRESET_TEMPLATE_SPEC.md), round 1

Reviewer: opus-reviewer (fresh, independent; did not write the spec). Date 2026-12-02.

## Summary

Four SUBSTANTIVE findings, all small to fix in the spec. None reopens a maintainer ruling (MC-6690 and MC-6691 are taken as given).

- S1: the specified `cloneValue` change does not cover non-object template entries (null, booleans, arrays of any length). The fork keeps those entries. Under the current code they make the reader throw, or they are silently rewritten on the next whole-list write.
- S2: the spec claims the recorded `after` is the normalized value the writer stored, but nothing does that. Normalization in the writer runs after the op is recorded, so when the normalized value differs, undo and redo are refused.
- S3: the T-F9/T-a7 guard ("an item write on a preset with no template is refused") has no mechanism on the `editField` path, given the specified registry row (`editWhenAbsent: true`).
- S4: stage c is downgraded to Tier 1 while the one open design question behind the wrong-item-write guard stays open. Revision 3 had given that question to a stage c Gate 1; revision 4 hands it to an in-session plan.

The two premises the brief asked about hold, verified against source: `sessionEdit` records the restore point and the label as `editField` does, and session-kind steps are never parsed. The parity table is complete in substance; editorial notes below. No previous-round rebuttals exist (first round on revision 4).

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\707-spec`, HEAD `e7029c078`, dirty: `docs/design/studio/PRESET_TEMPLATE_SPEC.md` (the revision under review), untracked `Agents/mc/707-spec.md`, `Agents/stages/707/`. Source read with Read/Grep; one node one-liner executed (below). No vitest run, no `pnpm check` (spec-only review, no code changed).

## Findings

### S1 SUBSTANTIVE, blocks-merge (stage a): `cloneValue` must handle every JSON entry, not only objects

- The plan (5, "Value kind") says `isPromptItemList` accepts any list the codec can copy as plain JSON. It says `cloneValue` "copies an object entry with `toPlainJson`" and otherwise keeps its behaviour.
- The plan (3, last table row; 2 "Compatibility") requires that non-object entries are kept as read.
- `normalizePromptTemplate` keeps such entries: `if(!item || typeof item !== 'object'){ continue }` (`src/ts/storage/database.svelte.ts:3055-3058`). Arrays are also kept: they reach the `switch(item.type)` with no case.
- Today's `cloneValue` maps every element that is not a string or number to `[item[0], item[1]]` (`src/ts/studio/history/fieldAccess.ts:138-143`).
- The preset reader calls `cloneValue(raw)` on every read that matches the kind (`src/ts/studio/edit/presetTarget.ts:166-167`), and the writer calls it on every assignment (`presetTarget.ts:509`).
- Executed: node one-liner with the verbatim `cloneValue` body. Command and output under Evidence.
  - A `null` entry makes the reader throw. Every read of that preset's template fails loudly (form, history focus through `readOwnerFields`, replays).
  - A `true` entry becomes `[undefined, undefined]`.
  - `[1,2,3]` becomes `[1,2]`.
  - Either way the next whole-list write stores the damaged entry. That is silent loss in upstream preset data, which travels in `.bin` (MC-175, MC-350).
- Also, `parseOpShape` runs `parseFieldValue` (and so `valueMatchesKind`/`cloneValue`) before `isOpAllowedFor` (`historyModel.ts:717-718, 767-769`). A stored record naming the path with such an entry would throw inside `parseOwnerRecord` instead of being refused, which contradicts T-a1.
- Why the tests miss it: T-a4 tests "a non-object entry carried through a move", with no named shape. A string entry passes under the specified design.

Required fix:
- Specify that for this kind every element that is not a string or number is copied with `toPlainJson`. A bias row `[string, number]` copies identically, so existing kinds are unchanged; T-a5 pins that. Alternatively, the template path's reader and writer copy the whole list with `toPlainJson`.
- `isPromptItemList` catches the codec's throw (bigint, cycle) and returns false.
- T-a4/T-a5 fixtures name `null`, `true`, a 3-element array and a nested object. Each is carried unchanged through a read, an edit of another item, a move and an undo.
- Add a mutant: `cloneValue` that copies only plain objects, which T-a4 must kill.

### S2 SUBSTANTIVE, fix-in-this-PR (stage a): the normalization point leaves recorded values and stored values unequal

- 4.6 claims: "The recorded `after` is the normalized value the writer stored". 2 and 5 put `normalizePromptTemplate` in the adapter writer.
- `buildFieldEdit` records `after = { had: true, value: cloneValue(input) }` before anything is written (`src/ts/studio/edit/studioSetters.ts:390, 400-402`).
- `sessionEdit` records the builder's ops as returned (`ownerHistory.svelte.ts:1000-1026`).
- Nothing re-reads the value after the write.
- A replay's precondition compares the live reading with the recorded value (`historyModel.ts:1557-1560`; `holdsResultOf` at `:1685`).
- So whenever `normalizePromptTemplate(next)` differs from `next`, the edit stores a value that differs from its recorded `after`, and its undo is refused "changed elsewhere". T-a4's own normalizer fixture is such a case: "a plain item without `role`", "a legacy `cache.role`".
- An undo writes `before` through the same normalizing writer. When `before` held a legacy value, the stored value then differs from `before` and the redo is refused. The 4.6/T-a4 promise "undo restores ... exactly" then does not hold.
- In practice the live list is normalized at load and in `setPreset`, so this needs a runtime writer that leaves a legacy value. But the spec asserts an invariant with no mechanism behind it, and the specified T-a4 case either fails or is written to the mechanism by accident.

Required fix:
- Pick one domain and state it. Either:
  - the reader returns `normalizePromptTemplate(plain copy)` and every builder produces normalized lists, so recorded `before`/`after`, live readings and stored values all compare in the normalized domain and the writer's normalization is idempotent; or
  - the writer does not normalize.
- T-a4 asserts that undo **and** redo of an edit made over a list holding a legacy value both land.
- Re-target M-a2 accordingly.

### S3 SUBSTANTIVE, fix-in-this-PR (stage a): T-F9's refusal has no mechanism for field edits

- T-F9 says: "an item write to a non-list template is refused `precondition`". T-a7 says: "an item write on a preset with no template (absent, `null`, a string) is refused".
- The registry row in 5 is `editWhenAbsent: true`.
- `buildFieldEdit` refuses an absent `before` only when `editWhenAbsent` is false (`studioSetters.ts:394`).
- `readPath` reads absent, `null` and a string template as `{ had: false }` (`presetTarget.ts:166-180`: not of the kind, `keepForeign` unset, `absent: 'notSet'`).
- The edit check in 5 judges only new entries against `current`. It does not refuse when `current` is not a list.
- So `editField(owner, 'presetPromptTemplate', list)` on a preset without a template records and writes a new template. Only the `sessionEdit` builders read the live list.
- The plausible route is a teardown flush or a held port write after the switch's undo unmounts the section.

Required fix (any one, stated in 4.3 and 5):
- the edit check refuses when `current` is not a list (the enabling switch then goes through `sessionEdit` only; drop the "or `editField`" alternative in 4.8), and/or
- the card's text port `read()` returns `null` when the live value is not a list or the position is out of range, so `fieldWrite.ts:69-73` drops the held write.

T-a7 names the call path it drives (the form's check and port, not a bare `editField`). It includes a held write flushed after the switch's undo, with a mutant that removes the guard.

### S4 SUBSTANTIVE, fix-in-this-PR (plan, sections 4.2 and 7): stage c is Tier 1 while the wrong-item-write guard design is still open

- Revision 3 gave "when a field captures its expected item" to "stage c's Gate 1".
- Revision 4 changes this to "stage c's in-session plan settles" (4.2) and makes stage c Tier 1, with a short in-session plan and no plan gate (7 table).
- The expected-item guard is the only defence for the brief's failure scenario: a held text write landing on the wrong item after a reorder. It is also the guard behind T-F10 and the T-c6 composition case.
- The long-text controller captures only `base` text when a write becomes owed (`src/ts/studio/longText/fieldWrite.ts:96-99`). It refuses only when the stored text differs (`:74-78`). Two items with equal text pass that check: a freshly added item has `text:''`.
- Where the expected item is captured and refreshed, and whether the shared `fieldWrite.ts`/`LongTextWritePort` contract changes for it, are design decisions with a data-integrity consequence. They are not implementation detail.
- `docs/workflow/gates.md:9` and `:15`: in doubt, take the higher tier.

Required fix: settle the capture rule in this spec. State:
- the capture point (for example, alongside `base` when the write becomes owed);
- that the expected item is refreshed after each landed write;
- that the guard compares the item at the position as a whole;
- which module owns it, and whether `fieldWrite.ts` changes;
- the mutant M-c7 then pins.

Alternatively, mark the guard retrofit as Tier 2 with its own Gate 1, and keep the rest of stage c Tier 1.

### E1 EDITORIAL: premise "sessionEdit records the restore point and the label as editField does" is VERIFIED

- `sessionEdit`: `deriveRestoreWrites(built.ops, ...)` and `commitStep({ label: built.label, ..., coalesceKey: null, replacesRestore: true })` (`ownerHistory.svelte.ts:1008-1026`).
- `editField`: the same calls with `replacesRestore: true` (`:1182-1199`).
- Differences: `editField` checks the path against `SET_PATHS_BY_KIND` before building (`:1148`), while `sessionEdit` refuses through `isOpAllowedFor` after building (`:1005`), with the same outcome. `sessionEdit` needs a session target (`:997`).

Update the section 11 row to VERIFIED and drop the 4.3/4.8 fallback, or keep it marked as unnecessary.

### E2 EDITORIAL: premise "session-kind steps are never parsed" is VERIFIED

- The only production caller of `parseOwnerRecord` is `studioHistoryStore.ts:483`, keyed by `StoredOwnerKey`.
- `parseStep`/`parseOp`/`parseFieldValue` have no other callers (Grep over `src/ts`, excluding tests: 9 hits, all in `historyModel.ts` plus that one).

### E3 EDITORIAL: missing consumers in stage a's audit

- `valuesEqual` is also called by `historyFocus.ts:57-60` (`sameFieldRead`). It is fed by `readOwnerFields`, which reads every focus-bearing path, the template included, around every replay (`ownerFields.ts:39-43`; `StudioScreen.svelte:170`).
- The generic preset test builds a value per kind and falls through to a string for an unknown kind (`presetFields.svelte.test.ts:118`).
- The frozen rule limits session-only kinds (`fieldRegistry.frozen.test.ts:386-387`).

Name all three in 4.8/5 and the stage a file list.

### E4 EDITORIAL: wording and cost of the text write path

- 4.3 says text writes happen "after composition and the pause". In fact the controller writes on every non-composing `input` (`fieldWrite.ts:95-106`); the pause only coalesces steps.
- On a 100-item, about 200 KB template, each keystroke makes several full-list walks:
  - `valueMatchesKind` and `cloneValue` in the reader;
  - the card's list build;
  - `buildFieldEdit`'s `valueMatchesKind`, `cloneValue` and a second read;
  - a deep `valuesEqual`;
  - the writer's check and copy;
  - `normalizePromptTemplate`'s `structuredClone`;
  - the new proxy of the whole list.
- Classic edits one field in place.

Extend P3/T-a6 to time one keystroke on the 100-item fixture, and add typing in a card to R6 (Note 9 is the floor).

### E5 EDITORIAL: token `prepare` must match `tokenizeAccurate` exactly

`tokenizeAccurate` removes only the **first** `{{slot}}` (`data.replace('{{slot}}','')`, `src/ts/tokenizer.ts:419`). 4.4 says "strip `{{slot}}`". Say "the first occurrence", or T-c1's local-route equality fails on a text with two slots. Also say that a non-string counted value is skipped: `tokenizePreset` would throw on it.

### E6 EDITORIAL: parity row 24, the inner format switch reading

Classic shows the switch on only for a truthy `innerFormat` (`PromptDataItem.svelte:349`). Clearing the textarea to `''` flips it off and hides the field. State Studio's reading of `''`; either choice is a design default to list.

### E7 EDITORIAL: two classic behaviours not named in the parity table

- A click anywhere on the header row toggles the card (`PromptDataItem.svelte:221-229`), where Studio uses a chevron button (row 11).
- During a drag, classic previews the reordered list (`PromptSettings.svelte:65-80`), where Studio shows a drop line (row 9).

Both are deviations under existing defaults; name them.

### E8 EDITORIAL: device row for the picker

The type picker ships in stage a (4.1, T-a8, `studioPresetTemplateAddTitle` in stage a), but its phone-width check is in R2 (stage b). Move the picker check into R1.

### E9 EDITORIAL: wrong-preset undo

The routing tests and M-a5 cover edits. Add to T-a2 an undo after a preset switch: a step recorded while the preset was active, replayed while it is inactive, writes the slot only and leaves `db.promptTemplate` unchanged. This is the brief's "undo writes into the wrong preset" scenario.

### E10 EDITORIAL: retention bound scope

Each preset is its own session owner, so the memory bound is per owner times the owners edited in a page session. T-a6/P3 should state the page-level bound it accepts.

### E11 EDITORIAL: the structural flush is untested until stage c

Stage a ships remove and move by button with the flush of 4.2. Stages a and b ship without the expected-item guard. The flush's tests (T-c6 cases, M-c4, M-c6) come in stage c. Native focus moves to a tapped button, and its blur commits the held text, so the button path is covered in practice. Even so, add one stage-a jsdom case: a held composition in another card, then remove or move by button, and the text lands on its own item.

### E12 EDITORIAL: edit check signature

`promptTemplateEditAllowed(next, current)` cannot know "the entry it replaces" (carried keys) for an `editField` edit without the index or the expected item. Add the parameter.

A type change keeps `name` but is judged as a new entry. A stored non-string `name` would then refuse the type change. Say whether a kept `name` is carried as stored.

## Rebuttals from the previous round

None (first Gate 1 round on revision 4).

## Evidence

Execution:
- Command (PowerShell, node), body copied verbatim from `fieldAccess.ts:138-143`, types removed: `node -e "const cloneValue=(value)=>{if(!Array.isArray(value)){return value} return value.map((item)=>(typeof item==='string'||typeof item==='number'?item:[item[0],item[1]]))}; ... cloneValue([true]), cloneValue([[1,2,3]]), cloneValue([{type:'plain',text:'x'}]), cloneValue([null])"`.
- Output: `[[null,null]] | [[1,2]] | [[null,null]] | null throws: TypeError`. JSON prints `undefined` as `null`.
- This is a diagnostic of the current body. It is not a test of the planned change.

Source (read on `e7029c078`, reasoning):
- `sessionEdit` and `editField` planning: `ownerHistory.svelte.ts:991-1027, 1134-1200`.
- Parsing: `historyModel.ts:407-426, 709-770, 894-909`; caller `studioHistoryStore.ts:483`.
- Kind helpers: `fieldAccess.ts:79-143`. `FieldValue`/`fieldValueEquals`: `historyModel.ts:218-235`.
- Replay preconditions: `historyModel.ts:1557-1560, 1682-1686`. Commit and cap: `historyModel.ts:48-50, 3474, 3548-3599`.
- Adapter: `presetTarget.ts:154-195, 275-281, 448-468, 504-584, 586-685`. Rows: `presetFields.ts:33-99, 282, 504`.
- Normalizer: `database.svelte.ts:3030-3082`; uses at `:206, :537, :2374, :2669`. `PRESET_NULLISH_FILLS`: `:2459-2463`. Locks: `presetLocks.ts` holds no `promptTemplate`.
- Edit builder: `studioSetters.ts:384-420`.
- LT write controller: `longText/fieldWrite.ts:50-134`. S4 port: `StudioPresetAdvancedForm.svelte:348-358`.
- Drag: `listDrag.svelte.ts:34-89`, `StudioRegexList.svelte:191-217`, `layoutDrop.ts:34, 76`, `windowHost.svelte.ts:223` (private).
- Tokens: `tokenizer.ts:186, 239, 418-425`, `prompt.ts:71-92`, `longText/tokenCount.ts:21-96`, `tokenCountApp.ts:47-104`.
- Classic: `PromptSettings.svelte:25-269`, `PromptDataItem.svelte:1-378`, `BotSettings.svelte:698-708, 781, 802`, `templateCheck.ts:1-81`.
- Keys in `en.ts`: `promptTemplate` "Prompt template" (`:2488`), `studioItemCount` (`:2604`), `studioPresetOobaForeign` (`:3175`), `studioPresetUnknownValue` (`:3261`), `ltTokEstOnline` (`:3468`), `chatShellMoveUp`/`Down` (`:26-27`). No `studioPresetTemplate*` key exists yet.
- numberList precedent: `git show --stat 71b761baa`. `fieldAccess.ts`, `fieldRegistry.ts`, `historyModel.ts` (2 lines) and `sessionKinds.ts` changed; `ownerHistory.svelte.ts` and `studioSetters.ts` did not. This confirms revision 4 change 3.

Section 1 anchors spot-checked and matching: `database.svelte.ts:2374, 2669, 3050-3082`; `presetTarget.ts:586-596, 636-683`; `historyModel.ts:48-50`; `fieldAccess.ts:126-143`; `ownerHistory.svelte.ts:228-235, 317`; `listDrag.svelte.ts:34-89`; `windowHost.svelte.ts:223`; `layoutDrop.ts:34`; `presetFields.ts:504`; `tokenizer.ts:186-187, 418-425`; `PromptDataItem.svelte:65-105, 253-269`; `StudioPresetAdvancedForm.svelte:87, 278, 1134`. Not every anchor in the spec was opened; this list is the checked subset (PARTIAL by design).

Parity table (13): checked against the three classic files in full. Raw 35 classic rows plus 1 Studio-only row. The counts in the spec are arithmetically right (17 + 6 + 9 + 3 = 35). The only omissions are E6 and E7, both editorial.

Stages, tiers, models, reviewers, slot:
- Stage a: Tier 2, Opus, opus-reviewer, holds the history-core slot only. This is correct, and the files listed for it are the right ones apart from E3.
- Stage b: Tier 1 is acceptable. Its classic change is a CG extraction, and its writes go through stage a's path.
- Stage c: see S4.
- No stage b or c file is a history-core file. `windowHost.svelte.ts` is a shared windowing file; an export-only change there is acceptable.
- Locales: stage a adds 2 keys and stage c about 16, each with 7 locales and localeParity in the same PR (MC-058). Stage b adds none. Consistent.

## Simpler path (advisory, MC-777)

Mostly none found. One alternative was considered. The fork already has a session path whose adapter reads only foreign readings (`presetSepParamsModes`, `presetTarget.ts:131-152`). Foreign readings are deep-copied with `toPlainJson` and compared with `sameJsonValue`, which is exactly what S1 asks for, with no change to `valuesEqual`, `cloneValue` or the `FieldValue` union. But `buildFieldEdit` refuses values outside the kind, so typing would need `sessionEdit`, which never coalesces: one step per keystroke against a 100-step cap. That needs a history-core change of its own. The proposed kind is the smaller change.

The S1 failure class goes away entirely if `cloneValue` copies every non-scalar element through `toPlainJson` rather than branching on shape. That is simpler than the specified "object entries" special case, and it keeps the existing kinds identical.

## Open items

- Retention cap kind and number: deferred to stage a's Gate 1 by design (P3). Not a blocker here.
- S4's choice (settle now, or a Tier 2 split) is the designer's and orchestrator's; either satisfies the finding.

## Artifacts

- This file: `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\gate1-report-1.md`.
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\707-spec\g1r1-diff.txt`: the revision 3 to 4 diff, captured for reading.
- No repository file was written. No git or index write was made.
