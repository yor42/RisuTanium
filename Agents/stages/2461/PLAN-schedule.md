STATUS: PLAN READY

# PR 2 (#2461): a schedule may change characters and settings (desktop)

Revision 2, after Gate 1 round 1. Source: the frozen copy `src-frozen/`, which holds stages 1 to 3 of PR 1; read only. The app and its tests were not run; one probe outside the repository checked the delete stamp. PR 2 builds on PR 1 (`PLAN-undo.md`, as built in `reports/code-undo1.md`).
Path keys: S = src/ts/process/utility/schedules, I = src/ts/iris, M = src/ts/process/mcp, U = src/ts/process/utility, T = src/ts/studio.

## Summary
- A new switch on a schedule, off by default, desktop only. With it on, a run can read app data and suggest changes, and the app applies them once the finished reply is saved.
- The write path stays the existing card path (`applyHybridCard`). It gets one unattended option that writes to a closed character without opening it, and leaves a card pending where a press would mark it changed or failed.
- The change and the card's "applied" mark are written in one synchronous step while no save is running, so both land in the same save. That closes both torn-save cases.
- Anything not applied stays a card in the reply, with its reason. Later runs are told what happened to earlier cards.
- The character that is open on screen can be trashed too, if nothing in it changed (MC-17473). It then closes, as with "Auto-approve everything".
- S/scheduledRun.ts gets one added line.
- About 730 application lines, plus 13 strings in 8 languages. Tier 2: Gate 2 by `opus-reviewer` (commit order of card and change, a permission gate).
- No open product questions. Two design choices to record are under Open items.

## Changes since round 1
| Finding | Section | Change |
|---|---|---|
| F1 | 3, 6, T18, M19, M24, M25 | ADDRESSED, all four closure conditions. One helper returns the named character as a plain copy for the private check and the stamp, also for a placeholder named by id. The stamp hashes the form the character is stored in. That leaves out the two chat fields the review names and three more differences that would also have broken it: `reloadKeys`, missing default fields and an empty `alt` list (EXECUTED). |
| F2 | 4 (Coder note), T23, M22 | ADDRESSED. The cause is `judge` throwing, not the timer. The outcome is set before `flushSync`, and T23 throws. |
| F3 | 7 | ADDRESSED. The warning names chats and modules. |
| F4 | Open items | ADDRESSED. Two design choices, no rulings; the server runner is the next stage of #2461 (MC-17392), no new issue. |
| Q1, now MC-17473 | 5, 6, 7, invariant 5, A8, T18, M26 | The open character can be trashed. `cardLeftOpen` is gone, the switch's text says it, and section 6 says what closes. |
| Checklist 1 | 3, T20, M21 | `storedByTool` starts at zero too. |
| Checklist 2 | 7 | No text needed: without an assistant the card doesn't show the switch at all (`fullControls`). |
| Checklist 3 | 4, 7 | `persisted: false` gives `cardLeftFailed`. |
| Checklist 4 | A6, T13 | The test raises the limit. |
| Checklist 5 | Expected files, T22 | `irisCardsMember`, `irisCardBytes` and `readShape` are named. |
| Checklist 6 | 7, invariant 1 | Stated, and a line for the PR body. |
| T13 and M13 | Required tests, Mutants | M13 has a real wait. |
| Missing test | T25, M27 | A continued part offers no suggesting tools. |
| Extra limitations | Risks | Added. |
| PR 1 as built | 4, 6, 7, Expected files | Four conflicts, listed under "PR 1 as built" in section 4. |
| S/runCopy.ts | Expected files | Free now; still not needed. |

## Requirements and scope
| Source | Requirement |
|---|---|
| MC-15073 | Own switch, off by default, reported in every run |
| MC-17390 | Applied when the reply is finished, also for a closed character; an edited part is not overwritten and stays a card; every reply lists what changed |
| MC-17391 | Everything a card can change; one warning that names hidden instructions |
| MC-17470, MC-17471 | If the old value doesn't fit in the chat, the schedule leaves the card |
| MC-17473 | A schedule may also trash the character that is open on screen, if it is unchanged since the suggestion and has no work in progress; the switch's text says so |
| MC-17472 | Paused runs keep and apply their cards: PR 3. Until then the switch says they change nothing |
| MC-13207 | No grant, handle, alias or approval member in schedule records |
| MC-13891 | Reading needs the assistant's own permission per character |

**Left out on purpose:** the server runner (the next stage of #2461, MC-17392), paused runs (PR 3), applying after a restart what a crash left as cards, and any extra confirmation or cap.

## Approach and stages

### 1. The switch
- **Shape:** `ScheduleArmAuth.appData?: true`, in the state file only, never in the database. The name passes `introducedForbidden` (fragments grant, handle, alias, approv).
- **Read and write:** `armAuthOf` returns it only for exactly `true` with `tools: true`. `RunAuthorityInput`, `authorityAuth` and `makeArm` carry it. Like `files`, it isn't in the arm hash.
- **Only writer:** ScheduleRunCard's save, through `writeArm`. `startAuthority()` pre-fills it from `editing.auth`; without that, every edit would drop it.
- **Shown** only with `fullControls && hostKind === 'desktop'`, disabled while tools are off. If the assistant's "Read app data" is off, a line says so and Save still works.
- **Run:** `buildLoop` honors it only when `!serverFolder`, so the server runner ignores it even if a state file holds it. `UnattendedSnapshot` gains `appData?: boolean`, and `unattendedGate` lets `internal:appdata` and `internal:iris` pass only with it. The gate already runs on every call.
- **Restore:** `clearScheduleArmsForRestore` empties the arms, so the switch goes with them.
- **Continued part** (`run.earlier !== undefined`): reading stays, suggesting is off until PR 3, because that part has nowhere to keep cards. T25 covers it.

### 2. Reading
`buildLoop` registers the run with `registerAppDataRun`:

| Input | Value | Why |
|---|---|---|
| `target` | `null` | The character open on screen gives no permission. The model picks one with `app_open_character`. |
| `asker`, `autoApproved` | absent | Nobody is there. |
| `grantKey.conversationId` | the run id | The page's "for this conversation" permissions are looked up by conversation id, so none match. Saved "Always" permissions go by assistant and still count. |
| `allowed` | `readsAppDataFor(assistantId)` and the same `readsEpoch` as at the start | As in an attended run. `readsAppDataFor` becomes an export. |
| `onRefused` (new) | reports to the run | See below. |

- **Refused reads:** without an asker, `admitGiven` and `confirmPrivate` call `onRefused(tool)`. The run records it through `onException` with the existing reason `refused`. The log entry stays `refused` from `run`, never `deny` from `dialog`; the private branch gets the same entry (today it writes none). The model gets a text that fits an unattended run instead of "ask the user to open it".
- **Private characters:** without an asker nothing is readable. In an unattended run a delete is also refused, judged on the copy from section 6, because a placeholder carries no license. An attended run allows that suggestion because the person decides.
- **Assistant doesn't read app data:** the run goes on without these tools and reports one `refused` row, as it does for a missing folder.

### 3. Suggesting for a character that isn't loaded
- In `callOnAppData`, before the dispatch and only when `loop.unattended` is set, a placeholder target is loaded with `loadAdmitted` (a copy; the list isn't changed). One copy is held per loop, for the current target, with the placeholder's `coldstorage` value.
- `characterIdLookup(loop, copyOf?)` returns that copy only while the slot is still the same placeholder. Without the argument it behaves as today.
- **Why the fingerprints match:** copy and later load use the same functions on the same stored unit: `readUnit`, `checkUnit`, `applyStubStateOnRestore`, `applyCharacterDefaults`. `fpOf` hashes canonical JSON of plain values, so proxy or plain makes no difference. T8 proves it per part. A mismatch would leave the card as "changed" and never write.
- **Modules:** `draftModuleCard` and the module read take `acquireModule` for an unattended run when the module is a placeholder, and release it after the call.
- **Limits:** a card sink as in an attended run, with the person's own limits (`limit` and `toolLimits`) but `storedPending: 0` and no `storedByTool`, which reads as zero. Only this reply's suggestions count; otherwise three cards left over from earlier nights would stop the schedule for good. When a limit refuses one (`limit` or `tool-limit`), the sink sets `full`.
- **Tool texts:** one replacement list, `UNATTENDED_WORDING`, in I/irisUnattendedText.ts, applied to the tool definitions (`hybridIrisTools({ unattended: true })`) and to the results in `callOnAppData`. It replaces "Nothing changes until the user taps Apply…", "Nothing has changed; the user applies or discards it…", "The card can be applied only while that character is open" and "Wait for the user to decide…" with: "The app applies it after this reply. If the text was changed meanwhile, it stays a suggestion; a later run sees the outcome as a [Note] line." Attended wording stays byte for byte.

### 4. Writing without opening the character
**Selection tests on the path, and what replaces them:**

| Place | Today | Unattended |
|---|---|---|
| `applyHybridCard`, `holder.selected` | not selected: `not-open` | skipped; the character is loaded first |
| `cardTargetIsOpenAndSole` in I/irisApply.ts | selected, then binds `studioScreen.chaId` | resident, not a group, one holder; **no binding** |
| `resolveLiveTarget` in T/edit/studioSetters.ts, reached by every write, rollback and the second resolve of greetings | selected and shown in Studio | also accepts the granted chaId; duplicate, group, private and placeholder checks stay |
| `applyLifecycle`, delete | resident and selected | resident, selected or not; see 6 |
| `moduleOpenState` in I/irisModuleProposal.ts | the selected character has the module | optional chaId, `target.cha` |

**The grant:** new T/edit/characterWriteGrant.ts with `withCharacterWriteGrant(chaId, fn)` and `grantedCharacterId()`, built like `withModuleWriteGrant`, in a file without imports so a settings Apply still loads no Studio code: synchronous, not nestable, cleared in `finally`, not reactive. The grant never moves selection or Studio screen.

**One save for change and card.** `applyIrisProposal`, `applyOwnedCard` and `applyLifecycle` already do everything after their awaits in one synchronous block. That block, together with `decide`, runs through a new option `inOneSave(run)`:
1. `withCurrentTree(judge)` (S/scheduledRunBoot.ts already uses it) holds the save lock and calls `judge` synchronously, so no save pass is between its snapshot and its commit.
2. `judge` runs the sync checks of section 5, then the write under the grant, then `decide`, then sets the outcome variable, then calls `flushSync()` so marks set by effects exist before the lock is released.
3. The next save takes both. Without the option, an attended press behaves as today.

**Coder note:** `withCurrentTree` answers `current: false` although the write is done when `judge` throws, for example when an effect throws inside `flushSync`. (Its 30-second timer can't cause this.) So take the outcome from the variable, which is set right after `decide` and **before** `flushSync`, never from the answer. If `judge` never ran, the card is left with `cardLeftBusy`.

**Outcomes:** `HybridCardDeps.unattended` sets `requireUndo` (PR 1) and `autoApproved`. `decide` refuses `stale` and `failed`, so those cards stay pending; `applied`, `partial` and `unusable` are stored as today. `HybridApplyResult` gains `{ kind: 'left', reason }` beside PR 1's `no-undo-room`.

| What happened | Reason stored |
|---|---|
| The card reads `changed`, `decide` was asked for `stale`, or the delete stamp differs | `cardLeftChanged` |
| `no-undo-room` | `cardLeftUndo` |
| Seal, restore, import, sync press, live run in the chat, `hasWorkIn`, or `judge` never ran | `cardLeftBusy` |
| Popup editor open (section 5) | `cardLeftEditor` |
| Private; permission or switch gone | `cardLeftPrivate`; `cardLeftPermission` |
| `view().persisted` is false, `decide` was asked for `failed`, the character can't be loaded, or a delete has no stamp | `cardLeftFailed` |

The reason is written only while the item is still pending, so a card that was decided before something threw never gets one.

**PR 1 as built, and what it changes here:**
1. `no-undo-room` comes from `irisOutcomeFits`, which also looks at the size of the whole chat, not only at the old text. "Too long to keep" would often be wrong, so `cardLeftUndo` says that the chat has no room.
2. A regex card of a preset may answer `no-undo-room` although it is also stale. Its reason is then the missing room. Accepted.
3. `requireUndo` works for settings, personas and presets only; character and module cards ignore it. The `persisted` check below stays necessary for them.
4. `planIrisDecision` takes a decided item. `noteIrisCardLeft` needs the same checks for a pending one, so the replacement becomes a function of the stored item; its checks aren't copied. `factsFingerprint` is now `jsonFingerprint`.

`undoStateOf` and `undoHybridCard` need no change: they read the decided card and don't care who decided it.

**Undo later:** a character or module card is written only if `service.view(owner).persisted` is true; otherwise it is left with `cardLeftFailed`. Its steps are then in the normal Studio History. Settings, personas and presets use PR 1's stored value (`undo` on the item).

**Put-back between load and write: no hold.** The write block checks again, in the same synchronous step, that the character is resident. If it was put back meanwhile, nothing is written; the runner loads it once more and then leaves the card. After the write, put-back can't drop the change, because it only swaps a character without unsaved changes. A character loaded only for this is offered for put-back afterwards (`nominateForPutBack`).

### 5. The runner: new S/runCardApply.ts
**Start:** `loop.cards()` is called once, when the reply turn is built. It returns the turn member and holds the run's facts under its run id. Desktop `pageReport` in S/scheduledRunBoot.ts then calls `applyRunCards(report)` **without awaiting it**, so the ledger settles at once. Runs queue one after another.
- `report.replied` is true only for `done`, that is after `saveAndWait` answered `covered`. So the reply is saved before the first change. A stopped, failed, interrupted or unsaved run drops the held facts and applies nothing.
- The turn id (`pageReplyId(id, slot, slotAt)`) is one of the held facts, because the report has no slot.

**Per card, in order:**
1. Read the schedule's permission again (`readAuth`): off, unreadable, schedule deleted or edited stops the rest. Settling doesn't remove the arm, so a one-time schedule still has it.
2. The assistant still reads app data under the same epoch, and the character (for a module card, `target.cha`) is still on "Always" (`readGrantsOf`).
3. Load the character with `restoreArchivedForWriteQuiet`, the module with `acquireModule`.
4. `applyHybridCard(…, unattended)`.
5. Left over: store the reason on the card.

**Sync checks inside the write step:** `scheduleStateSealed()`, `restoreInProgress()`, `isBusy({ ignoreDialogWaits: true })` (import, sync press, backup), the chat has no live run, the assistant still allows reading, and the popup editor rule below.

**Open editors (read in source):**
- The popup editor copies the text when opened and writes it back on close, even if nothing was typed. It would silently undo the change. While `popUpEditorStore.open`, every edit card is left, and so is a delete of the character that is open on screen: closing it would lose the text being typed, which is work in progress. Creating and other deletes go on.
- The trigger effect sheet writes back through `buildEventEffects(open.ref, …)` and is refused if the event changed. Nothing to do.

### 6. Adding once, deleting
- **Adding twice, or "applied" without the change:** can't happen on this path. Change and mark are in one save, and nothing applies again by itself after a restart. If the app dies before that save, neither exists and the card is pending and correct.
- **Which character is meant:** new `namedCharacterCopy(loop, chaId)` in M/appdata/appDataOwner.ts, used by every unattended delete, whether the model gave an id or meant its current target. It admits the slot as `byId` does, reads it with `loadAdmitted` (a placeholder as a copy, a loaded character in place) and returns plain JSON, or `private` or `not-loaded`. The private check and the stamp both use this one result. `private` and `not-loaded` refuse the suggestion with a true text. It never depends on which character the run has opened, and the list isn't changed.
- **Delete stamp:** the pending delete item gains `stamp`, a hash (`jsonFingerprint`) of the whole character with chats, without `lastInteraction` and `trashTime`. `fp` stays `LIFECYCLE_FP`, so a person's press and older versions work as today.
- **How it is taken:** new `characterStamp(slot)` in I/irisDeleteStamp.ts, the only place that builds it, for the suggestion and for the apply:
  1. `toPlainJson(slot)`: drops `undefined` members, so the hash can't throw on them, and copies.
  2. `applyCharacterDefaults` on that copy, because loading for the apply fills these fields.
  3. `normalizeCharacterFromPlain(…).listOwner` from the store2 codec: the character as a later load gives it. It drops `isStreaming` and `activeStreamingDisplayOptimizationMode` in chats, `reloadKeys` and the placeholder fields of the character, and an empty `alt` list.
  4. Without `lastInteraction` and `trashTime`, hashed.

  EXECUTED on a sample: equal for a live character and its stored form, different after one new message, input unchanged. With only the two chat fields removed, `reloadKeys`, an empty `alt` list or a missing default field each still changed the hash. `reloadKeys` matters more since MC-17473, because the open character counts it up. Both modules load on use, not with the tools.
- **In the write step**, the runner compares the stamp and leaves the card if it is missing or different, if `hasWorkIn({ chaId })`, if the character is private, or if it is open on screen while the popup editor is open.
- **The character that is open on screen (MC-17473)** is trashed like any other, through the same `trashCharacterBySlot` and with the same effects as the attended delete:
  - It gets its trash time, keeps its place in the list and is marked for saving; its folder is remembered.
  - The selection becomes "none" (`selectedCharID` is set to -1). The chat closes and no chat is open. No other character is opened.
  - Studio closes if it was open, because its visit ends when the selection moves.
  - The toast "Moved 1 character to the trash" with Undo appears, as today. Undo and a restore from the trash don't open the character again.
  - If another character is open, selection, chat and Studio stay as they are.

### 7. The report
- **Changed:** the decided cards in the reply, with today's lines ("Applied to {name}: {fields}") and PR 1's Undo.
- **Left:** `left: reason` on the pending item, written by `noteIrisCardLeft` (U/conversations/conversationStore.ts) through `planIrisDecision`, with the same expected-content check as an outcome. It changes no turn mark. `IrisTurnCards` shows one line under the card. It disappears once the card is decided.
- **Limit reached:** `irisCards.full: true` on the member; one line under the cards.
- **Later runs:** `runPromptMessages` in S/runNotes.ts passes `irisCardNotes` to `promptTurnsAfter` and appends `afterSummary`, as a normal send does. Today a scheduled run doesn't see them. `irisCardNote.ts` is meant to load on use only, and since PR 1 it reaches Studio code, so `recallRunNotes` loads it with `import()` before anything else, also when the assistant has no memory, and only if a turn holds cards. `runPromptMessages` stays synchronous and uses the loaded module. A failed load gives a request without these lines.
  - This also adds the lines to requests of schedules with the switch off, on Android and on the server. That is right, since the cards are in those chats too, but the PR body must say it.

| Key under `iris` | English |
|---|---|
| `cardLeftChanged` | Left for you: this was changed in the meantime |
| `cardLeftEditor` | Left for you: a text editor was open |
| `cardLeftBusy` | Left for you: the app or this character was busy |
| `cardLeftPrivate` | Left for you: this character is private |
| `cardLeftPermission` | Left for you: the permission was turned off |
| `cardLeftUndo` | Left for you: this chat has no room to keep the old text for Undo |
| `cardLeftFailed` | Left for you: this couldn't be applied |
| `cardsFull` | This reply reached the limit for suggestions, so some changes weren't suggested. You can raise it in the Iris settings. |

| Key under `scheduledRuns` | English |
|---|---|
| `cardAppDataLabel` | Change characters and settings |
| `cardAppDataNote` | Each reply applies its changes itself and lists them. It can edit characters, scripts, modules, personas, presets and settings, create characters and move characters to the trash. This includes the character you have open: it closes, and you can restore it from the trash for 30 days. |
| `cardAppDataPauseNote` | A run that pauses to ask you doesn't change characters or settings yet. |
| `cardAppDataWarning` | Hidden instructions in a web page, a file or a character can make the run change things here or pass on what it reads. It reads and changes only characters set to "Always allow" for this assistant, and reads their chats and modules too. All names, personas, presets and settings need no permission. |
| `cardAppDataReadingOff(assistant)` | "Read app data" is off for {assistant}. Runs go on without this until you turn it on under Assistants. |

Without an assistant the card shows no tool switches at all, so `cardAppDataReadingOff` always has a name. If the assistant is removed later, the run treats reading as off (section 2).

The coder checks the wording against docs/workflow/ui-copy.md; the translator writes the other 7 languages.

### Stages (one PR)
1. Write path: grant, `inOneSave`, unattended option, stamp and its compare. 2. Reading, copies, `namedCharacterCopy`, texts. 3. Switch, gate, `buildLoop`. 4. Runner, report, notes, card texts. 5. The line in S/scheduledRun.ts, last.

### PR 3 sketch: paused runs
1. **Keep:** when a part pauses, its cards go into the entry as `PauseEntry.cards` (tool, target, args, fp, stamp). The desktop entry file keeps unknown members, so 0.1.4 to 0.1.6 carry them.
2. **Size:** the landing header has a line limit, so cards don't travel in it. On the desktop the landing reads them from the entry.
3. **Go on:** `buildLoop` turns `propose` on for a continued part and seeds its sink with the entry's cards, so limits and numbering cover all parts.
4. **Land:** `scheduledPairOf` puts the merged member on the assistant turn before `fitTurnSteps`.
5. **Apply:** `createPauseLanding.finish` calls the same `applyRunCards` after its `covered` save. The held facts name the landed turn id instead.
6. **Permission:** a continued run may start after a restart, so the held facts are rebuilt from the entry and the current arm.
7. **Denied or expired question:** a run without a reply applies nothing, as in PR 2. If the cards should then stay visible, that is a question for PR 3.
8. `cardAppDataPauseNote` is removed.

PR 2 prepares this with `cards()`, held facts that carry the turn id, and the additive item members.

## Expected files
| File | Change | Lines |
|---|---|---|
| S/runCardApply.ts (new) | held facts, queue, per-card order, reasons | 150 |
| T/edit/characterWriteGrant.ts (new) | the grant | 25 |
| I/irisUnattendedText.ts (new) | wording list | 30 |
| I/irisDeleteStamp.ts (new) | `characterStamp` | 20 |
| T/edit/studioSetters.ts | accept the granted chaId | 5 |
| I/irisApply.ts | split off the sync block, `inOneSave`, target check without binding | 35 |
| I/irisCardApply.ts | unattended option, `left`, delete rules; header comment (who may decide a card) | 75 |
| I/irisOwnedApply.ts, irisModuleProposal.ts | `inOneSave`; chaId for `moduleOpenState`; module load | 40 |
| I/irisCardSink.ts, irisCardFacts.ts, irisProposalSink.ts, irisLifecycleTools.ts | `stamp`, `full`; the unattended delete asks for the copy | 40 |
| U/conversations/irisCards.ts, conversationStore.ts | `stamp`, `left`, `full` in `irisCardsMember`, `irisCardBytes` and `readShape`; `noteIrisCardLeft`; header comment | 50 |
| M/irisclient.ts, M/appdata/appDataOwner.ts, appDataRun.ts, appDataClient.ts | copy for a placeholder, `namedCharacterCopy`, `onRefused`, texts, module load | 100 |
| S/scheduleState.ts, scheduleArmHash.ts, runCommands.ts | `appData` | 12 |
| M/unattended.ts, src/ts/process/request/toolLoop.ts | gate, snapshot type | 10 |
| S/unattendedRun.ts | registration, sink, `cards()` | 65 |
| S/scheduledRunBoot.ts | start from `pageReport` | 6 |
| S/runNotes.ts | card notes, loaded on use | 25 |
| U/utilityConversation.svelte.ts | export `readsAppDataFor` | 1 |
| src/lib/Utility/ScheduleRunCard.svelte, IrisTurnCards.svelte | switch and warning; reason lines | 40 |
| src/lang (8 files) | 13 keys | 104 |

Also `conversationStore.svelte.test.ts`: its closed list of exports gains `noteIrisCardLeft`, with the turn-mark check it asks of every new writer.

S/runCopy.ts is free again but needs no change: the reasons belong to the card and are shown by `IrisTurnCards`.

**Owned by another session, listed apart:**
| File | Edit |
|---|---|
| S/scheduledRun.ts | one line in the existing `fitTurnSteps({ … })` call of `produce`: `...(runLoop.cards?.() ?? {}),` |

## Invariants and compatibility
1. With the switch off, a run advertises, stores and reports exactly what it does today. Only its request changes: it gains the `[Note]` lines of earlier cards.
2. Nothing is applied before the reply is saved, or for a run that isn't `done`.
3. A change and its card's mark are in the same save.
4. A write needs the card's fingerprint (for a delete, the stamp) to match in the same synchronous step.
5. Selection, open chat and Studio screen don't change, with one exception: trashing the character that is open closes it (section 6). No other character is ever opened.
6. No character without "Always", and no private one, is read or changed.
7. A card that isn't applied stays pending with nothing changed.
8. The server runner never gets these tools in this PR.

| Version | `auth.appData` | `stamp`, `left`, `full` |
|---|---|---|
| 0.1.3 | has no schedules | has no cards; carries turn members (inherited) |
| 0.1.4 to 0.1.6 | ignored; stays through other writes; dropped when that schedule is saved there, which leaves it off | ignored; such a card is an ordinary pending card and can be pressed |
| This version, older data | missing means off | missing: no reason line; a delete without a stamp is never applied by a schedule |

No migration. `.bin` and upstream are not affected.

## Acceptance scenarios
- **A1** Switch on, a closed character on "Always": after the reply its description is changed, the reply says so, the open character and Studio are as before. After a restart, Studio History undoes it.
- **A2** Switch off, or on the server runner: no such tools, nothing changed.
- **A3** Editing the time of a schedule keeps the switch; a restore clears it.
- **A4** A character without "Always", or only allowed for this conversation, is not read; the report says a step was refused and the log names no person.
- **A5** The person edits the field before the apply: the edit stays, the card stays with its reason.
- **A6** One reply with a lorebook addition, a persona, a preset, a setting, a module and a new character: each lands exactly once. (The default limit is 3 suggestions per reply; this needs a higher one.)
- **A7** The app dies at any point: each change and its card agree, and nothing is applied twice.
- **A8** Delete: an unchanged character goes to the trash, also a closed one the model named by id without opening it, and also the one open on screen, which closes with no other opened. With a new message, a reply in progress, or a text editor open over the open character: card stays.
- **A9** Popup editor open, restore, sync press, or switch turned off between two cards: the rest stays as cards.
- **A10** Stopped, failed or unsaved run: nothing applied.
- **A11** Limit reached: the reply says so. Older waiting cards don't use up the limit.
- **A12** The next run is told what was applied, and suggests against the new text.
- **A13** Old value too long, or no room left in the chat: the card stays, with its reason.

## Required tests
Classes: **R** regression reproducer on base 656f9f6cc, **DESIGNED, NOT DEMONSTRATED**; **G** compatibility guard (may pass before and after); **D** test of a new rule: it calls code the base lacks, so no pre-fix failure is claimed and its mutant is the proof.
Fixtures (MC-329): cards come from the real tools and sink, characters and conversations go through the store2 codec (except in T18 (b), where that would hide the defect), placeholders are real store2 stubs, history is the real service.

| Id | Scenario | Class | Pre-fix base and expected failure, or guard | Fixture / file |
|---|---|---|---|---|
| T1 | A12: a run's request in a chat with a decided card contains its `[Note]` line | R | 656f9f6cc: assertion fails, the line is missing from what `runPromptMessages` returns after `recallRunNotes` | runNotes.test.ts |
| T2 | A2: with no `appData`, advertised tools, gate answers and stored turn equal today's | G | same result today | unattendedGate.test.ts, scheduledRunBootDesktop.test.ts |
| T3 | A2: server branch of `buildLoop` with `appData: true` in the arm offers no such tool | D | | advertisedForUnattended.test.ts |
| T4 | A3: save, edit and restore of the switch; no `appData` with tools off; the record guard accepts it | D | | ScheduleRunCard.svelte.test.ts, scheduleArmAuthority.test.ts, scheduleRestoreClear.test.ts |
| T5 | A4: a "for this conversation" permission of the page doesn't admit the character; "Always" does; the open character doesn't by itself | D | | appDataRun.test.ts |
| T6 | A4: a refused and a private read each give one `refused` row and a `refused`/`run` log entry, never `deny` | D | | appDataClient.test.ts |
| T7 | An unattended delete of a private character is refused, also for a placeholder named by id; attended is still offered | D | | real stub; irisLifecycleProposal.test.ts |
| T8 | Placeholder: for each card kind, the card made from the copy reads `live` after `restoreArchivedForWriteQuiet` | D | | real stub; irisUnattendedApply.svelte.test.ts (new) |
| T9 | A1: each character card kind (fields, lorebook, regex, greetings, scripts) applied to a closed character while another is selected; selection and `studioScreen` unchanged; Undo after restart | D | | same |
| T10 | A second field write is refused: the first is rolled back on a closed character, card left | D | | same |
| T11 | Module card through a closed character, module a placeholder | D | | irisOwnedModule.svelte.test.ts |
| T12 | The grant is gone after a throw, and a nested one is refused | D | | characterWriteGrant.test.ts (new) |
| T13 | A7: a save pass is held between snapshot and commit while a card is applied; after every commit the decoded store has both change and mark, or neither. Cards: lorebook add, new character, persona, module, and one reply with all six of A6 | D | | higher limits on and card limit raised; pattern of irisImportSaveTear.test.ts, real save loop |
| T14 | A5: field edited after the reply: left `changed`, value untouched, not decided `stale` | D | | runCardApply.test.ts (new) |
| T15 | A10: `replied: false` applies nothing and drops the held facts | D | | same |
| T16 | The ledger settles while an apply is still waiting | D | | scheduledRunBootDesktop.test.ts |
| T17 | A9: switch turned off, permission removed, seal, sync press or popup editor between card 1 and 2: card 2 left with its reason | D | | runCardApply.test.ts |
| T18 | A8, trashed when unchanged: (a) a placeholder named by id that was never opened, while another character is the current target; (b) a loaded character whose chat has `activeStreamingDisplayOptimizationMode: undefined` and `isStreaming`, with `reloadKeys` set, an empty `alt` list and a default field missing: stamped, put back, loaded again, compared; (c) the open character: selection is -1, Studio closed, no other opened, toast with Undo posted; (d) a closed one while another is open: selection and Studio unchanged. Left: new chat message, `hasWorkIn`, missing stamp, open character with the popup editor open | D | | (a) real stub; (b) `setDatabase` sets the fields and the real put-back runs, never a codec round trip before the stamp; runCardApply.test.ts, irisUnattendedApply.svelte.test.ts |
| T19 | A13: `no-undo-room` leaves the card with `cardLeftUndo`, once for a long old text and once for a nearly full chat; `persisted: false` gives `cardLeftFailed` | D | | real `irisOutcomeFits`; runCardApply.test.ts |
| T20 | A11: older pending cards don't count, nor does an older waiting delete or new-character card; both limits within a reply set `full` | D | | irisCardSink.test.ts |
| T21 | No unattended tool definition or result contains "taps Apply", "the user applies" or "Wait for the user"; attended texts unchanged | D, G | | irisOwnedToolText.test.ts |
| T22 | `left`, `stamp` and `full` survive the codec and the outcome write of another card; items without them show as today. `noteIrisCardLeft` leaves turn marks and other turns alone and refuses a decided item | G, D | extra members already travel | irisCardsCompat.test.ts, IrisTurnCards.svelte.test.ts, conversationStore.svelte.test.ts |
| T23 | An effect throws inside `flushSync`, so the real `withCurrentTree` answers `current: false` with the write done: the card counts as applied, gets no reason, and the next card goes on | D | | real save loop and a throwing effect, no fake answer; irisUnattendedApply.svelte.test.ts |
| T24 | A one-time schedule still applies after its ledger entry settled | D | | scheduledRunBootDesktop.test.ts |
| T25 | A continued part (`earlier` set, also as an empty list) with the switch on offers the reading tools but no suggesting tool | D | | advertisedForUnattended.test.ts |

`localeParity`, scheduleModuleGraph.test.ts, irisCardApplyLoad.test.ts, irisUndoLoad.test.ts and `pnpm check` also run.

## Mutants to kill
| Mutant | Killed by |
|---|---|
| M1 the gate passes `internal:iris` without `appData` | T2 |
| M2 `buildLoop` ignores `serverFolder` | T3 |
| M3 `startAuthority` doesn't pre-fill the switch | T4 |
| M4 `grantKey.conversationId` is the real conversation | T5 |
| M5 the open character is passed as `target` | T5 |
| M6 a refused read is logged as `deny`, or not reported | T6 |
| M7 the copy skips `applyCharacterDefaults` | T8 |
| M8 `bindStudioCharacterWhileClosed` still runs | T9 |
| M9 the grant is cleared before the rollback | T10 |
| M10 `moduleOpenState` ignores the given chaId | T11 |
| M11 the grant isn't cleared in `finally` | T12 |
| M12 `inOneSave` runs the write without the lock | T13 |
| M13 `decide` is called after `judge` returned and after a real wait (a timer tick), so the held save can commit in between. Without the wait the mutant may survive and proves nothing | T13 |
| M14 `stale` is decided instead of left | T14 |
| M15 `replied` is not checked | T15 |
| M16 `pageReport` awaits the apply | T16 |
| M17 the permission is read once per run instead of per card | T17 |
| M18 one sync check is removed (one mutant each: seal, busy, popup editor for edits; popup editor for a delete of the open character) | T17, for the last one T18 |
| M19 the stamp isn't compared, or a missing one passes | T18 |
| M20 `requireUndo` isn't set | T19 |
| M21 `storedPending`, or `storedByTool`, counts older cards (one mutant each) | T20 |
| M22 the outcome is taken from the answer of `withCurrentTree`, or set after `flushSync` (one mutant each) | T23 |
| M23 `irisCardNotes` isn't passed on | T1 |
| M24 the copy for a delete is taken only for the current target | T18 (a), T7 |
| M25 the stamp hashes plain JSON with the volatile fields left in; and one mutant without step 2 (defaults) | T18 (b) |
| M26 an unattended delete still needs the character to be closed, or opens another one | T18 (c) |
| M27 suggesting stays on for a continued part | T25 |

## Risks and trade-offs
**Why the save lock instead of an equality check for added entries:** a check would need a rule per list kind and wouldn't close "applied without the change". The lock closes both with an existing function. Its cost is one small read per card and a short wait while a save runs.

Known limitations, one line each in the PR body:
- If the app closes between the reply and the apply, the changes stay as cards and nothing applies them later by itself.
- If the app dies within a few seconds of a change to a character or module, the change is saved but its Undo step can be missing.
- Studio History keeps at most 2 MB per character and 4 MB in total, so many nightly changes push out older steps (inherited).
- Two suggestions in one reply for the same text: the second stays a card.
- A new run or message in the same chat during the apply leaves the remaining cards.
- A popup editor left open overnight leaves all edits as cards. It is also used for chat messages, so a message left open there does the same.
- For up to 100 ms after a popup editor closes, its text may not be written back yet. Rare.
- Text typed in a field that saves only on leaving it can overwrite a change applied meanwhile, or is lost if its character is trashed. Rare.
- For a delete, small things count as a change, too: opening another chat of the character or reading a new reply. The card stays.
- If a preset change succeeds only in part, the card says so but has no Undo (as with a press).
- A character that is edited and deleted in the same reply is not deleted.
- When one module can't be read, saves carry all modules unchanged; a module change then waits, although its card already says applied.
- Applying to a large closed character loads it into memory until the next put-back.

**Cost of the stamp:** it reads the whole character in one step while the save lock is held. EXECUTED in Node on a plain object of 20 MB with 40,000 messages: about 0.4 s. A live character in the app will be slower; the coder tries one large character once and reports the time.

## Premises
| Premise | Status |
|---|---|
| Every Studio write and rollback goes through `resolveLiveTarget`; its selection test | REOPENED |
| `withModuleWriteGrant` as the pattern | REOPENED |
| `withCurrentTree` runs `judge` synchronously under the lock that covers a whole save attempt, snapshot to commit | REOPENED (saveLoop.ts, `withWriteLock` in globalApi.svelte.ts) |
| Conversations are encoded with every pass, characters only when marked, so both torn cases exist without the lock | REOPENED in part (save loop and front encoding read); order within a pass INHERITED from inv-b |
| Persona, settings and lifecycle cards decide and write in one synchronous block; character, module and preset cards decide right after the write | REOPENED |
| `pageReport` runs before the settle and is awaited; `replied` only for `done`; `done` only on `covered` | REOPENED |
| Settling doesn't remove the arm | REOPENED by search (only `writeArm` and the clear write arms); T24 covers it |
| Scheduled requests are already guarded from plugins (`limitInterceptorsFor`), which app-data tools require | REOPENED |
| No existing "for this conversation" permission can match a run id | REOPENED (lookup by conversation id) |
| Copy and load use the same functions | REOPENED; per-part equality is T8 |
| `normalizeCharacterFromPlain(…).listOwner` is the form a load gives; `loadAdmitted` reads a placeholder as a copy and refuses a private one | REOPENED; the stamp's equality EXECUTED on a sample, on real put-back it is T18 (b) |
| The attended delete stamps, records the folder, marks and sets the selection to -1 (`trashSlotsNow`); Studio ends its visit when the selection moves | REOPENED |
| `judge` throwing gives `current: false` with the write done; the 30-second timer doesn't | REOPENED (saveLoop.ts); the timer route EXECUTED by the reviewer |
| Without an assistant the card shows no tool switches | REOPENED (`fullControls` in ScheduleRunCard) |
| PR 1's names and results | REOPENED in the frozen copy; its stage 4 (the card's button) isn't in it |
| Popup editor writes back on close; trigger sheet refuses a changed event | REOPENED |
| Scheduled runs don't pass card notes today | REOPENED (S/runNotes.ts); both request builders call `recallRunNotes` first, REOPENED for S/scheduledRun.ts, by search for S/schedulePrepare.ts |
| Older versions: unknown auth and card members; 0.1.3 | INHERITED from inv-c |
| The desktop app has one window; a second PC works on its own copy and sync asks on a conflict | INHERITED from inv-b and inv-c |
| History limits and save delay | INHERITED (delay constants seen, sizes not reopened) |

## Open items
- No product questions.
- **Design choices to record** (tagged "design choice", not rulings):
  1. For a schedule, the suggestion limits count only the cards of the same reply. The person's own limits still apply per reply.
  2. While a popup text editor is open, edits stay as cards. New in this revision: so does a delete of the character that is open on screen, because its typed text would be lost. This reads "no work in progress" in MC-17473 to include text being typed.
- **Next stages of #2461**, no new issues: paused runs (PR 3, MC-17472), then the server runner (MC-17392).
- **For the session:** PR 1 changes the same functions in I/irisCardApply.ts and I/irisOwnedApply.ts, so PR 2 starts from PR 1's merged state.
- **For the PR body:** the known limitations above, and that scheduled requests now carry the notes of earlier cards everywhere, also with the switch off, on Android and on the server.
- Artifacts: this file; `irisauto/scratch-plan2-r2/` with the round 1 plan, `probe.ts` (the stamp check, bundled from the frozen source) and the edit script.
