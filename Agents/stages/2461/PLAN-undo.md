STATUS: PLAN READY

# PR 1 (#2461): Undo on decided cards for personas, settings and presets

Source 656f9f6cc. Read only; nothing built or run. Path keys: I = src/ts/iris, U = src/ts/process/utility/conversations, H = src/ts/studio. READ = opened for this plan.

## Summary
- Applying a persona, settings or preset card stores the old value on that card in the chat, as one added member `undo`. The card then has an Undo button that also works after a restart.
- **There is no "undone" mark.** The card compares the live value with the stored old and applied values each time it is shown. Deleted and created characters already work this way (`lifecycleSubjectState`). So Undo writes only the value, never the chat: there is no order between two writes, no crash between them, and no conflict in the chat record.
- Undo works only while every changed value is still exactly what the card applied. Otherwise it writes nothing.
- The old value is stored only if the turn and the chat stay inside their size limits. If not, a press still applies the change and the card says there is no Undo. With `requireUndo` (for PR 2) nothing changes and the result is `no-undo-room`.
- About 540 application lines plus 4 strings in 8 languages. Tier 2 (persisted member), Gate 2 by `opus-reviewer`. No open product questions.

## Requirements and scope
| Source | Requirement |
|---|---|
| MC-17391 | Undo for personas and settings |
| MC-17470 | The old value is in the chat, with the card; works after a restart and on a synced PC; deleting the chat deletes it; too long: a schedule leaves the change as a card |
| MC-17471 | The same for a changed preset |
| MC-17073 | Cards applied by "Auto-approve everything" get it too (same code path) |

In scope, by tool: `iris-propose-persona-edit`, `-settings-edit` (plain settings and modules on/off), `-preset-edit`, `-preset-regex-edit`, `-preset-template-edit`.

Left out on purpose:
- Character and module cards: Studio History already survives a restart.
- Create and delete cards: the trash.
- `partial` preset cards: no stored old value; they keep today's text, which points to Studio > History.
- Cards decided by older versions: nothing was stored, so they look as today.
- A Redo on the card.
- The schedule switch and everything unattended (PR 2).

## Approach and stages

### 1. Stored shape
An added member of a decided item, written only with outcome `applied`. `state` stays `applied`, because `DECIDED_STATES` is a closed set in 0.1.4 to 0.1.6. The member stays `irisCards.v: 1`.

```
undo: { v: 1, kept: false }                     // did not fit
undo: { v: 1, kept: true, changes: [Change] }

Change =
  { k: 'value',  key, had: true, old, now }     // setting key, persona argument or preset argument
  { k: 'value',  key, had: false, now }         // there was no value before
  { k: 'module', id, old: boolean }             // on/off for all chats; the applied value is !old
  { k: 'list',   key: 'regex' | 'promptTemplate', at, drop, rows, old, now }
```
- `now` is the SHA-256 of the applied value's canonical JSON, so the new text isn't stored a second time.
- A list stores only the changed stretch: at index `at`, remove `drop` rows and insert the old `rows`. Its `old` and `now` are hashes of the whole list. One edited template item therefore costs one item, not the whole template.
- **Every value is a fresh JSON copy.** Proposals are deep-frozen (`deepFreeze`), and a frozen object inside the `$state` database would break its proxy.

### 2. New module I/irisUndoRecord.ts (pure, no app state)
| Export | Does |
|---|---|
| `undoRecordOf(proposal, lists?)` | Builds the member from the frozen proposal's `before` and `after`. For regex, `lists` gives the rows before and after the write. |
| `undoUpperBound(proposal, rowsBefore)` | For regex before the write, when the result isn't known yet: `rows` is the whole old list. The final record is never larger. Any other kind returns the exact record. |
| `NOT_KEPT` | `{ v: 1, kept: false }` |
| `readUndo(item)` | Strict reader and allow-list, see 5. Returns the record, `not-kept` or null. |

The hash is `factsFingerprint` in I/irisCardFacts.ts, exported as `jsonFingerprint`.

### 3. New module I/irisUndoState.ts (reads live values)
`undoStateOf(item)` returns:

| Result | When |
|---|---|
| `null` | no readable record, or not an applied card of the five tools |
| `not-kept` | the old value didn't fit |
| `offered` | every live value equals what was applied |
| `back` | every live value equals the old one |
| `moved` | anything else: a later edit, only some values match, persona or preset gone or its id held twice |

`offered` is tested before `back`. Live reads use the existing readers, so the right copy is always read:
- settings: `scalarNow` and `enabledModules`;
- persona: `soleHolderIndex` and `personaFactsAt` (the selected persona is read from the mirror);
- preset: `presetStateOf`, `readPresetField`, `presetRegexRows` (the active preset is read from the working settings).

It statically imports H/edit/presetTarget. That is why it is separate from the record module: the settings and persona Apply must stay free of the Studio graph, as its header says. I/irisProposal, which U/irisCardNote.ts already imports, brings in H/edit/studioSetters, so the note gains little load.

### 4. Apply: keeping the old value
**Room check:** new `irisOutcomeFits(conversationId, turnId, n, decided, limits)` in U/conversationStore.ts. It builds the same next turn as `writeIrisCardOutcome` (shared helper) and is true only when all three hold:
1. `turnBytes(next turn) <= turnBudget(limits.turnBytes)`. With the limit off, that is still `HARD_TURN_BYTES`, so no unit can grow past what a save takes.
2. `limits.conversationBytes` is 0 or `conversationBytes(next) < limits.conversationBytes`. Sending is refused at `>=`, so the old text alone never makes a chat refuse its next message.
3. `entryGuardTripped(next)` is false.

`applyOwned` loads `readUtilityLimits` dynamically before the synchronous block, because conversationLimits.ts imports `globalApi`.

**Persona and settings** (`applyOwnedCard`), in the existing synchronous block:
1. refused and stale checks as today (a changed card is still decided `stale`);
2. build the record; if it doesn't fit: with `requireUndo` return `no-undo-room` and write nothing, otherwise use `NOT_KEPT`;
3. `decide('applied', undo)`, then write, as today.

**Presets** (`applyStudioOwned`): the write comes first, as today.
1. After the stale checks and before `takeReviewConfirmation`: with `requireUndo`, test `undoUpperBound`; if it doesn't fit, return `no-undo-room`.
2. Write.
3. On `applied`, build the exact record, use `NOT_KEPT` if it doesn't fit, then `decide`.

A record that can't be built (a value without a JSON form) counts as not fitting.

**Seam for PR 2:**
- `HybridCardDeps.requireUndo?: true`; `autoApplyTurnCards` already passes its deps through.
- `HybridApplyResult` gains `{ kind: 'no-undo-room' }`: nothing changed, the card is still pending.
- It concerns only the five tools above; other cards ignore it.
- `OwnedApplyContext` gains `hasRoom(undo)` and `requireUndo?`; `decide` takes an optional `undo`. `decidedItem`'s `extra` gains `undo`.

### 5. Reading old values back (allow-list)
`readUndo` gives null, so no button, unless each change fits the card's own tool:

| Tool | Allowed keys | Allowed old value |
|---|---|---|
| settings | `IRIS_SCALAR_SETTING_KEYS`; module ids that are non-empty strings | only the type of the rule: finite number, string or boolean |
| persona | `IRIS_PERSONA_ARGS` | string |
| preset fields | `IRIS_PRESET_FIELDS` | finite number or string, as the field is declared |
| preset regex / template | exactly one change with that list's key | `at` and `drop` whole numbers of 0 or more; `rows` a list |

- **Ranges, option lists and the model list are not checked.** The old value may be the user's own plugin model or an unusual number. `scalarAllowed` and `presetValueAllowed` would refuse those, so they must not be used here.
- The type rule moves into a pure `settingValueFits(key, value)` in I/irisOwnedKind.ts, which `scalarNow` then uses too.
- Module on/off additionally passes today's `moduleRefusal` when Undo is pressed (exported from irisSettingsProposal.ts), so stored data can't switch on a module with an MCP server.

### 6. The press
`undoHybridCard(conversationId, turnId, n, deps)` in I/irisCardApply.ts finds the applied item, then calls `undoOwnedCard(item, deps)` in I/irisOwnedApply.ts. It returns `undone`, `changed`, `failed` or `ignored`.

After all loads, in one synchronous block:
1. `undoStateOf(item)` must be `offered`; otherwise `changed`, nothing written.
2. Write:
   - setting: assign the old value, or `delete` the key if there was none (as other root settings are cleared today), then `refreshLook`;
   - module: `setModuleGlobal`, after all named modules passed `moduleRefusal`;
   - persona: `editPersona` (writes entry and mirror);
   - preset fields: `service.editField`, or `service.clearField` if there was none; template: `editField` with the whole old list; both through `runIrisTransaction`, so a refusal rolls back;
   - preset regex: one `service.objEdit` step that removes `drop` rows at `at` and inserts the old rows. These are the drafts `regexMove` uses, with label action `replace`.
3. `undoStateOf(item)` must now be `back`, otherwise `failed`. Request a save and raise the refresh signal.

A second press finds `back` and does nothing.

### 7. Answers to the brief's cases
| Case | Behavior |
|---|---|
| Two cards on one field | Only the newer has Undo. After it is undone, the live value is what the older card applied, so that card's Undo appears. |
| Another persona selected meanwhile | The persona is found by id and written to its own entry; the mirror is written only if it is selected. |
| Preset activated, deactivated or reordered meanwhile | Found by id; the adapter picks the live copy on each read and write. |
| Undo in Studio and on the card | They don't fight. The card's Undo is a normal new Studio step. After an undo in Studio, the card shows "changed back" and has no button. |
| `presetWriteGated` | Undo answers `failed` and writes nothing; the gate lifts in the next task. |
| Press during a live run of the chat | Allowed: Undo writes nothing to the chat. Apply still waits, as today. |
| Read-only conversation | No Undo button, like Apply and Discard. |
| Two pages | Undo is an ordinary edit of the setting, persona or preset, under the existing rules. The chat record isn't touched, so it can't conflict. Undo in both pages writes the same value. |
| Crash after Apply, only the chat saved | The live value is the old one, so the card truthfully shows "changed back". |
| Crash after Apply, only the value saved | The card is pending and reads "changed", as today. The window is milliseconds (inv-b section 5). |
| Crash after Undo, before the save | The applied value is still there and Undo is offered again. |

### 8. What the model is told
`ownedOutcomeText` in U/irisCardNote.ts gives the new line when the state is `back`; otherwise today's line. Names and field labels only, never old text.

Checked for the stored old text leaking elsewhere (READ):
- Prompts, summaries and scheduled notes go through `shownTurnOf` and `labelledTurn`, which copy named members only.
- Copy and Save as Markdown use those shown turns.
- Memory search uses `content` only (`retrievalSources`).
- The settings report has only a count of the conversations.
- No use of the conversation list was found in `src/ts/plugins` or `src/ts/process/mcp`.
- It is in `.rtb` and the sync folder, as MC-17470 says. `.bin` leaves conversations out (inherited from inv-c).

### 9. Card and texts
Only `IrisTurnCards.svelte` changes. A decided row keeps its line and gets, by state:

| State | Shown | Key (under `iris`) and English text |
|---|---|---|
| `offered` | button | existing `uiCommon.undo` "Undo"; its accessible name includes the card's line |
| `back` | replaces the line | `noteChangedBack`: "Applied to {name}, then changed back: {fields}" |
| `moved` | small line | `cardUndoMoved`: "Changed since, so it can't be undone here" |
| `not-kept` | small line | `cardUndoNotKept`: "Can't be undone: the old text was too long to keep in this chat" |
| press answered `failed` | small line until the next read | `cardUndoFailed`: "Couldn't undo this change" |

- Button: same classes as the other card buttons (`min-h-11`, focus ring), `data-part="utility-iris-card-undo"`. It is disabled while a press is in progress, not while the chat has a run.
- An Undo doesn't write the chat, so cards in other turns wouldn't notice it. A small rune counter, I/irisUndoSignal.svelte.ts, is raised by each Undo and read in the component's effect.

### Stages
1. Record, strict reader, `decidedItem`, room check, seam. 2. Live state and note line. 3. Undo writes. 4. Card, strings, translations, one sentence in docs/wiki/Iris.md. One PR.

## Expected files
| File | Change | Lines |
|---|---|---|
| I/irisUndoRecord.ts (new) | build, upper bound, strict reader | 150 |
| I/irisUndoState.ts (new) | `undoStateOf` | 75 |
| I/irisUndoSignal.svelte.ts (new) | refresh counter | 8 |
| I/irisOwnedApply.ts | keep the old value, `undoOwnedCard` | 125 |
| I/irisCardApply.ts | `requireUndo`, `no-undo-room`, limits, `undoHybridCard` | 60 |
| I/irisOwnedKind.ts, irisSettingsProposal.ts, irisCardFacts.ts | `settingValueFits`; export `scalarNow`, `moduleRefusal`, `jsonFingerprint` | 20 |
| U/irisCards.ts | `undo` on `DecidedIrisItem`, `readShape`, `decidedItem`; header comment ("never the text" is no longer true) | 18 |
| U/conversationStore.ts | shared next-turn helper, `irisOutcomeFits` | 30 |
| U/irisCardNote.ts | the "changed back" line | 8 |
| src/lib/Utility/IrisTurnCards.svelte | button and lines | 45 |
| src/lang/en.ts and 7 locales | 4 keys | 32 |

No change in S/scheduledRun.ts or S/runCopy.ts, which other sessions own.

## Invariants and compatibility
1. An old value is stored only if the turn stays within `turnBudget` and the chat below its limit.
2. With `requireUndo`, `no-undo-room` means that neither app data nor the chat changed.
3. Undo writes only if every changed value is still the applied one, and then all of them or, for presets, none.
4. Undo writes only keys that the same card's tool can change.
5. Undo never writes the conversation.
6. The user's own old value is never refused for its range or for being a plugin model.
7. No request contains the stored old text.

| Version | What it does with `undo` |
|---|---|
| 0.1.3 | Has no cards; carries turn members unchanged (inherited from inv-c) |
| 0.1.4 to 0.1.6 | Ignore it, show "Applied", keep it when they decide another card of the turn (`writeIrisCardOutcome` in 0.1.4: READ; 0.1.5 and 0.1.6 inherited). A value changed back here still shows "Applied" there. |
| This version, older cards | No `undo`, so no button and no new line |

No migration. Upstream and `.bin` are not affected.

## Acceptance scenarios
- A1 Persona card applied, app restarted, Undo: the old text is back in the entry and, if selected, the mirror.
- A2 Settings card with a number, a switch that had no value and a module: Undo restores all three, and the look updates.
- A3 Preset card (fields, regex, template; active and inactive preset), restart, Undo: the old values are back.
- A4 A later edit of any changed value: no button, the "changed since" line, a stale press writes nothing.
- A5 Two cards on one field are undone newest first.
- A6 Old text too long: a press applies and the card says it can't be undone; saving goes on. With `requireUndo`, nothing changes.
- A7 Forged or damaged stored data offers no Undo; the user's own plugin model comes back.
- A8 After an Undo, the next request says "changed back" and contains no old text.
- A9 An undo in Studio and one on the card can be mixed without losing an edit.
- A10 Read-only chat: no button. Live run: Undo works.

## Required tests
Classes: **R** regression reproducer, base 656f9f6cc, **DESIGNED, NOT DEMONSTRATED**; **G** compatibility guard (may pass before and after); **D** test of a new rule. A D test calls code the base lacks, so no pre-fix failure is claimed; its mutant is the proof.

Fixtures (MC-329): cards come from the real tool and sink (`draftOf`), go through the store2 codec (`seed` with `roundTrip`), and presets use the real history service, as in the existing irisOwned*.test files. "Restart" means: encode and decode the database, new history service, cleared card cache.

| Id | Scenario | Class | Expected failure on the base, or guard | Test file |
|---|---|---|---|---|
| T1 | A1: apply in the mounted card, restart, click Undo | R | assertion: no `utility-iris-card-undo` button | IrisTurnCards.undo.svelte.test.ts (new) |
| T2 | A2: same with a settings card | R | same | same |
| T3 | A3: main prompt of an active and an inactive preset; `$state` database | R | same | same |
| T4 | A3: regex add, change, delete and move; template change and move: the lists equal the old ones exactly | D | | irisOwnedUndo.svelte.test.ts (new) |
| T5 | The template after restart and `setDatabase` (which normalizes roles) still reads `offered` | D | | same |
| T6 | A4: edit one of two changed values, then press: `changed`, both untouched; persona deleted or its id held twice | D | | same |
| T7 | A5, for a setting and a persona | D | | same |
| T8 | Persona applied while selected, another selected, Undo: only the first persona's entry changes | D | | same |
| T9 | A6 press: persona text over the turn limit applies, `kept: false`, `turnBytes` within budget | D | | same |
| T10 | A6 with the turn limit off and a text near 4 MiB: the turn stays within `HARD_TURN_BYTES` | D | | same |
| T11 | A6 with the chat just below `conversationBytes`: not kept, and the chat stays below the limit | D | | same |
| T12 | A6 `requireUndo` for persona, settings, preset field and regex: `no-undo-room`, database and chat deep-equal to before | D | | same |
| T13 | A stale card with `requireUndo` is decided `stale`, not `no-undo-room` | D | | same |
| T14 | A7: key `openAIKey`, a persona key on a settings card, `presetApiType`, wrong types: no Undo, nothing written | D | | irisUndoRecord.test.ts (new) |
| T15 | A7: old `aiModel` is a plugin model, old temperature is out of range: Undo restores both | D | | irisOwnedUndo |
| T16 | A7: stored "module was on" for a module that now has an MCP server: `failed`, no value of the card written | D | | same |
| T17 | A8: `irisCardNotes` after an Undo gives the new line; the whole note lacks the old text | D | | same |
| T18 | A9: card Undo, then Studio Undo; Studio Undo first, then the card reads `back`; an edit in between survives | D | | same |
| T19 | A preset transaction refused at the second field: all fields keep the applied values, `failed` | D | | same |
| T20 | `presetWriteGated`: `failed`, nothing written; works after the lift | D | | same |
| T21 | A10: read-only shows no button; with a live run Undo works | D | | IrisTurnCards.undo |
| T22 | Undo in one turn makes the older card's button appear in another mounted turn | D | | same |
| T23 | An item with `undo` survives the store2 round trip and the outcome write of another card | G | extra members already travel | irisCardsCompat.test.ts |
| T24 | An applied item without `undo` shows exactly today's text and no button | G | same text today | IrisTurnCards.undo |
| T25 | A decided item with `kept: false` stays within the 128-byte reserve for minimal settings, persona and preset arguments | D | | irisCardsCompat.test.ts |
| T26 | irisCardApplyLoad.test.ts still passes; a settings Apply loads neither irisUndoState nor presetTarget | G | | irisCardApplyLoad.test.ts |

localeParity and `pnpm check` also run.

## Mutants to kill
| Mutant | Killed by |
|---|---|
| M1 `undo` isn't stored on `applied` | T1, T2, T3 |
| M2 rows and values are stored without a JSON copy | T3, T4 |
| M3 Undo skips the `offered` check | T6 |
| M4 `offered` when any instead of every value matches | T6 |
| M5 turn budget not checked | T9 |
| M6 with the limit off, no hard limit is used | T10 |
| M7 the chat total not checked, or `<=` instead of `<` (T11 includes the exact boundary) | T11 |
| M8 `requireUndo` checked only after the preset write | T12 |
| M9 room check before the stale check | T13 |
| M10 `readUndo` accepts any key | T14 |
| M11 Undo checks old values with `scalarAllowed` | T15 |
| M12 `moduleRefusal` not asked, or asked only after the first write | T16 |
| M13 the persona is written to the mirror without checking the selection | T8 |
| M14 the note ignores `back` | T17 |
| M15 preset fields are written without the transaction | T19 |
| M16 a missing old value is written as `false` or 0 instead of removing the key | T2 |
| M17 the refresh signal isn't raised | T22 |
| M18 `drop` is off by one, or rows are inserted in reverse | T4 |

## Risks and trade-offs
**Why no "undone" mark.** A mark needs a second kind of chat write, a rule for a crash between mark and value, and it can conflict between two pages. The cost of comparing instead: a value put back by hand also shows "changed back", which is true, and 0.1.4 to 0.1.6 can't tell.

Known limitations, one line each in the PR body:
- The card has no Redo. After an Undo, the assistant's text is gone, except in Studio History for presets until the app closes.
- One later edit of any value on a card with several changes blocks its Undo. For regex and template cards, so does an edit of any other row.
- Temperature, model and similar settings belong to the active preset. If you switch to a preset that happens to have the applied value, Undo changes that one.
- A preset field that had no value of its own can't be cleared once that preset is active; Undo then fails and changes nothing.
- Undoing "turn off" puts the module at the end of the list, as switching it by hand does.
- A switched module that was deleted later blocks the Undo of its card.
- With `requireUndo`, a regex change in a nearly full chat can stay a card although its exact record would have fitted.
- The limit for all chats together isn't checked here. The next message handles it, as today.
- Chats with such cards grow and reach their size limit sooner (accepted in MC-17471).

## Premises
| Premise | Status |
|---|---|
| `applyHybridCard` leads to `applyOwnedCard`; persona and settings decide first, presets write first | REOPENED |
| Frozen proposals hold every old value | REOPENED (regex: only the target rows, so the list is read around the write) |
| Outcome writes have no size check; `turnBudget`, `HARD_TURN_BYTES`; sending is refused at `>=` | REOPENED |
| One oversize unit stops saving for the whole profile | Comment read, not tested; the plan only relies on staying below it |
| Preset history is memory-only; the adapter picks the live copy; `clearField`, `editField`, `objEdit` | REOPENED |
| Undo and restore in Studio don't check form ranges | REOPENED (presetFields.ts comment, `buildFieldEdit`) |
| Prompt templates are normalized on load and preset switch, roles only | REOPENED; T5 covers it |
| Deleting a root setting is saved | Precedents read (`assistantStore`, `colorschemeCore`); T2 covers it |
| 0.1.3, 0.1.5 and 0.1.6 keep unknown members; `.rtb`, sync and `.bin` contents | INHERITED from inv-c |
| Conversations and settings may land in different commits | INHERITED from inv-b, inferred |

## Open items
- No product questions.
- For PR 2: use `requireUndo` and `no-undo-room` as in section 4. The result means "still pending, nothing changed", so the report can say that the old text was too long to keep.
- For the coder: check how the Studio History line reads for the regex step (label action `replace`, which falls to `studioRegexStepOther`).
- Artifacts: this file only.
