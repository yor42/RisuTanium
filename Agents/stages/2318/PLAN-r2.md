STATUS: PLAN READY

# #2318 scheduled-runs UI: implementation plan, revision 2 (designer)

## Summary
- Revision 2 after Gate 1 round 1 `[REJECT]` (`Agents/stages/2318/g1-r1.md`). It is self-contained: it replaces revision 1 (`Agents/stages/2318/PLAN.md`). Snapshot: worktree `schedui` at origin/main 2c71d8c8e. The only untracked paths are `Agents/mc/schedui.md` and `Agents/stages/2318/`.
- UI only. The one engine touch is `export` on `CAP_RANGES` (scheduleLedger.ts:37). The reviewer's advisory helper extraction is not taken (orchestrator arbitration; MC-13674 "#2318 stays UI only").
- F1: edit and create arm-answer handling is now observable per reason after the pre-read: a real `failWrite` (failed), a `failRead` byte swap on the second state read (unreadable), and a pass-through wrapper of `writeScheduleArm` (sealed, unsupported). There is also an order log of `store.writes` against the `utilitySchedules` identity. New rows: T-C3f/u/s/n, T-E1o, T-E2f/u/s. M10, M3 and M3b/M3c are killed by named rows.
- F2: one internal `runArmHashOf(db, raw)` in runCommands.ts, a line-for-line copy of the runner's `readItem` recipe (scheduledRun.ts:137-146), including the conversation-deleted branch. createRun, editRun and listRuns all use it. New rows T-L2 (create then list reads Active, for plain, Hybrid and bound-assistant conversations), T-L3 (assistant preset changed after creation reads Needs confirmation) and T-L4 (conversation deleted). New mutants M26 and M26b.
- E1-E7 are all addressed. Every finding's disposition is in the table at the end.
- Q1-Q7 from revision 1 are settled by MC-13678, MC-13679 and the MC-13679 session decisions. This plan uses those answers and has no open product question.
- Gate 2 for step 1 is opus-reviewer. The changed contract is the commit order of arm and item and the writes to the schedule state file.

## Requirements and scope
In:
- Settings section (S1-S2), Limits editor (S3), and the set-time card (S4) for create, edit and Turn on again.
- The Utility Schedule button on saved Utility and Hybrid conversations (MC-13672, MC-13678).
- The page rename (MC-13671).
- Off-app read-only display (MC-13676).
- The day-unreadable banner (MC-13675).
- maxSchedules at creation, counting every stored `run` entry (L6, MC-13678).
- The `updateSchedule` wrap (2280 G2 F2).
- The R5/E7 restore notices, kept unchanged, with the action labelled "Turn on again" (MC-13679).
- Locales through the translator (MC-058).

Out:
- Writing `runs` (MC-13670).
- Outcome events, the strip, toasts and durable report-once (L2).
- Reason wording for outcomes (MC-13679).
- Run now and Done by you (L7, MC-13674).
- DV-1..DV-6 (L1) and the clock-glitch floor re-confirm (L3). Both move with the engine ticket under MC-13670: nothing fires while the switch is locked (`Agents/stages/2302/STAGE_HANDOFF.md:33`).
- A Node state file (MC-13676).
- Theme parts: none are added.
- Pruning the ledger on delete: it is a member the claim port owns.
- Any change to `scheduledRun.ts`, `scheduleRunTarget.ts` or `scheduleClaimPort.ts`.

## Approach and stages

### 1. Files (owner step in brackets)
| File | Kind | Step |
|---|---|---|
| src/ts/process/utility/schedules/scheduleLedger.ts | `const CAP_RANGES` -> `export const`; nothing else | 1 |
| src/ts/process/utility/schedules/runCommands.ts | new: writers, state read, `runArmHashOf` | 1 |
| src/ts/process/utility/schedules/tests/runCommands.test.ts | new | 1 |
| src/ts/process/utility/schedules/tests/runCommandsParity.test.ts | new (runner harness) | 1 |
| src/ts/process/utility/schedules/tests/runDormancy.test.ts | new: static-import scan (E7) | 1 (rows for Svelte files are added in steps 3-5) |
| src/ts/process/utility/schedules/runCopy.ts (+ tests/runCopy.test.ts) | new: code -> copy, formatters (pattern remindCopy.ts) | 2 |
| src/lang/en.ts | `scheduledRuns` group after `reminders` (en.ts:4946-5016); values of `reminders.title` (:4947) and `settingsShellPageReminders` (:157) | 2 |
| src/lib/UI/GUI/CheckInput.svelte (+ CheckInput.disabled.svelte.test.ts) | optional `disabled?: boolean`, forwarded to the input, with `cursor-not-allowed opacity-60` when set | 3 |
| src/lib/Utility/WeekStrip.svelte | new: a read-only strip or a toggle picker | 3 |
| src/lib/Utility/ScheduleRunCard.svelte (+ .svelte.test.ts) | new: S4, with a busy guard on Save | 3 |
| src/lib/Setting/Pages/ScheduledRunsSection.svelte (+ .svelte.test.ts) | new: S1/S2 | 4 |
| src/lib/Setting/Pages/ScheduledRunLimits.svelte (+ .svelte.test.ts) | new: S3 | 4 |
| src/lib/Setting/Pages/RemindersSettings.svelte | an h3 "Reminders" heading after the h2; `<ScheduledRunsSection />` at the end | 4 |
| src/lib/Setting/Pages/RemindersSettings.svelte.test.ts | a stub mock of ScheduledRunsSection (as UtilityScreen.remindMe mocks ReminderEditor) and one title row | 4 |
| src/lib/Utility/UtilityScreen.svelte | the Schedule button beside Remind me (:700); the card below (:708-710) | 5 |
| src/lib/Utility/tests/UtilityScreen.schedule.svelte.test.ts | new | 5 |
| src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts | translator (MC-058) | 6 |

No change to: areaParts.ts, the lint registries, settingsPages.ts, and the three Settings mock files that stub RemindersSettings whole (schemeHostCensus.svelte.test.ts:118, escapeWalk.settings.svelte.test.ts:100, settingsRegistryRoots.svelte.test.ts:97). The ten unmocked Settings suites now load the new graph and are compatibility guards in T-X1 (E4).

### 2. Module API (runCommands.ts; signatures, no code)
- **Deps.** `RunDeps { now(): number; zone(): string; newId(): string }` and `defaultRunDeps()` (Date.now, `localZone` remindRuntime.ts:19, `randomUuid`).
- **Input types.** `RunRepeatInput = {kind:'once', date} | {kind:'daily'} | {kind:'weekdays'} | {kind:'weekly', days:number[]}`. `RunInput = {text, h, m, repeat}`.
- **`RunFailureReason`** = `empty-text | text-too-long | invalid-time | invalid-days | past | too-soon | conversation-gone | no-preset | assistant | preset-refused | no-model | max-schedules | state-unreadable | sealed | unsupported | arm-failed | list-refused | absent | not-editable | edit-failed | caps-invalid | caps-unreadable | store-refused`. `unsupported` is added (E3). It is used only by `saveRunCaps`/`resetRunCaps`. `RunFailure = {ok:false, reason, listReason?: ScheduleRefusal, presetText?: string, fields?: (keyof ScheduleCaps)[]}`.
- **`runsSupported(): Promise<boolean>`.** A dynamic `getAppStoreKind()` === 'tauri'; any throw answers false. It is the same predicate on which `patchScheduleState` and `writeScheduleArm` answer `unsupported` (scheduleState.ts:176-178, 226-228), so it is the snapshot answer, not a platform sniff (DESIGN P3).
- **`runPresetChoiceOf(record): string | null`.** The preset id a new or refreshed run stores (MC-13679 session decision): when `readAssistantBinding(record)` is `bound` and `findAssistant` finds it, the assistant's `presetId ?? record.preset?.id`; else `record.preset?.id`; else null.
- **`runArmHashOf(db, raw): Promise<RunArmDerivation>` (internal, F2).** This is the single derivation that create, edit, the card's preview and the listing use. It copies `readItem` (scheduledRun.ts:137-146) step for step:
  1. `saved = getSavedConversation(raw.target.conversationId)`.
  2. `mode = saved?.record.mode === 'hybrid' ? 'hybrid' : 'utility'`.
  3. `presetRead = saved === undefined ? {ok:true, presetId: raw.run.presetId} : schedulePresetId(saved.record, raw.run.presetId)`.
  4. `assistant = saved === undefined ? undefined : scheduleBoundAssistant(saved.record)`.
  5. `resolved = presetRead.ok ? resolvePresetCopy(db, presetRead.presetId, {kind:'mode', mode, assistant}) : null`.
  6. `model = resolved?.ok ? scheduleRunModel(db, resolved.found) : null`.
  7. `hash = model === null ? null : await scheduleArmHash(raw, model)`. This equals the runner's `sha256Hex(scheduleArmHashInput(raw, model))` (scheduledRun.ts:146, 651; scheduleArmHash.ts:49-56).

  It answers `{hash, conversationGone: saved === undefined, presetName: resolved?.ok ? resolved.found.name : null, refusal}`. `refusal` is null, or the first of: `assistant` (presetRead refused), `no-preset` (`resolved.reason === 'gone'`, E3), `preset-refused` with `presetText = resolved.text`, or `no-model` (model null). The shape check for raw (target and run objects, string ids) is that of `readItem`'s guard (:133-135); a raw that fails it answers `{hash:null, refusal:'not-editable'}`.
- **`prepareRun(conversationId)`.** Answers `{ok:true, presetName, caps} | RunFailure`. It builds a probe raw with `runPresetChoiceOf` and calls `runArmHashOf`. It feeds the card's "Runs with" and limits lines.
- **`readRunState(items: {id, armHash: string|null}[]): Promise<RunStateRead>`.** One `patchScheduleState` step that returns `patch: null`. It answers either:
  - `{ok:true, switchOn, caps, capNotes, capsShape: 'absent'|'object'|'unreadable', dayUnreadable, views: Map<id, {armAt: number|null, entry: ScheduleRunEntry|'opaque'|null}>}`, or
  - `{ok:false, reason: 'sealed'|'unsupported'|'unreadable'|'failed'}`.

  It is built only from exports: `capsOf`, `dayOf`, `ledgerOf`, `ownMember`, `readRunEntry`, `isRecord`, `isArmed`, `CAP_RANGES`. The view logic mirrors `snapshot` (scheduleClaimPort.ts:378-397), and T-S4 pins that.
- **Writers.**
  - `createRun(input & {conversationId}, deps?)` answers `{ok:true, id, armed}` or a failure.
  - `editRun(view, input, deps?)` answers `{ok:true, armed}` or a failure. It also serves Turn on again, which passes the stored fields unchanged.
  - `setRunPaused(view, paused)` and `deleteRun(view)` answer `{ok:true}` or a failure.
  - `saveRunCaps(values)` and `resetRunCaps()` answer `{ok:true}` or a failure.
- **`listRuns(deps?): Promise<RunListing>`** = `{state: RunStateRead, listUnreadable, entries: RunListEntry[]}`.
  - Entry = `{view, fields: RunFields|null, title, conversationGone: boolean, presetName|null, group: 'active'|'paused'|'needs-confirmation'|'newer', nextAt: number|null, last: ScheduleRunEntry|null}`.
  - For each readable `run` view it computes `runArmHashOf(db, view.raw).hash` and passes `{id, armHash}` to `readRunState`. It never uses another recipe (F2).
  - Inert `run` entries are taken with `armHash: null`. Unreadable entries have no envelope and stay in the reminder section only (remindCommands.ts:341).
- **`readRunFields(raw)`.** Answers id, conversationId, presetId, text, h, m and repeat (`readWallTrigger`, scheduleDue.ts:166).

### 3. State to data (DESIGN S1 states; E1 resolved)
| State (data-testid) | Source |
|---|---|
| 1 Loading (nothing rendered) | `listing === null` until the first `listRuns` answers. Refresh on a `DBState.db.utilitySchedules` change, on `onRescanRequest` and on a 30 s tick; stale refreshes are dropped (RemindersSettings.svelte:52-86 pattern). |
| 2 Switch locked (`scheduled-runs-switch`, `-locked-note`) | Shown only when `state.ok`: `CheckInput disabled check={state.switchOn}`, with no `onChange` writer. When `state.ok === false`, no switch value is shown: the CheckInput is not rendered and the locked note stays (E1). |
| 3 Off app (`scheduled-runs-off-app`) | `reason === 'unsupported'`. Rows are read-only with no action buttons, and the switch and Limits are hidden (MC-13676). |
| 4 State unreadable (`scheduled-runs-state-banner`) | `reason === 'unreadable'`. Limits show the defaults, the inputs are read-only and there is no Save or Reset. |
| 5 Day unreadable (`scheduled-runs-day-banner`) | `state.ok && dayUnreadable`. No action; nothing is written. |
| 6 List container | Not repeated: the reminders' `reminders-list-banner` covers it (RemindersSettings.svelte:220), and the section renders no rows. |
| 7 Sealed / failed (`scheduled-runs-sealed-note`, `scheduled-runs-action-error`) | `reason === 'sealed'` shows the note; `failed` uses `failStoreRefused`; command failures go through `runCopy.failureText`. |
| 8 Empty (`scheduled-runs-empty`) | `entries.length === 0` |
| 9 List (`scheduled-runs-group-<group>`, row `scheduled-run-item`) | Grouping is in the table below. |

Grouping, including E1:

| Condition | Group | Row content |
|---|---|---|
| `state.ok` | inert -> `newer`; `paused` -> `paused`; `views.get(id).armAt === null` -> `needs-confirmation`; else `active` | Next: `dueSlot({trigger, zone, now, floorAt: armAt ?? createdAt, last})` as at scheduledRun.ts:668-671; `idle.nextAt` or `due.slotAt`; `clock-changed` gives none. Last: the ledger entry, state and time only (MC-13679). |
| `state.ok === false` (unsupported, unreadable, sealed, failed) | inert -> `newer`; `paused` -> `paused`; else `active`. There is never a `needs-confirmation` group, a confirmation note or a Turn on again. | Time and repeat from the item (week strip); no Next or Last line, because arms and ledger are not readable here (plan detail from E1). |

Row title:
- `conversationGone` -> `reminders.conversationDeleted`, the same predicate as the reminders (RemindersSettings.svelte:107-114).
- Else the conversation title, or `reminders.untitledConversation`.

Row actions when `state.ok`:
- Edit (card in edit mode), Pause/Resume, Delete with `alertConfirm`, and in `needs-confirmation` "Turn on again" (MC-13679).
- When `conversationGone`, there is no Edit and no Turn on again: both always refuse `conversation-gone`. Pause/Resume and Delete stay (F2).
- Its group still comes from the runner-equal hash. An unbound deleted conversation's run can read `active`, which is what the runner sees: it reads the item as armed and then refuses at run time.
- Other target refusals (assistant gone, preset gone or refused, no model) leave the row in `needs-confirmation` with Turn on again. Pressing it shows that refusal's own text (MC-13679 plus the existing failure copy).

Test ids must not start with `reminders-section-` (RemindersSettings.svelte.test.ts:176 counts that prefix).

### 4. Write orders and failure mapping
**createRun** (a mirror of createRemind, remindCommands.ts:155-215):
1. Fields:
   - text trimmed and non-empty, at most 4000 code points;
   - `isWallTime`;
   - weekly days non-empty, distinct, integers 0-6, stored sorted;
   - once: `isCalendarDate` plus `checkLeadTime(remindInstant(...), now)` -> `past`/`too-soon`.
2. `getSavedConversation(conversationId)` undefined -> `conversation-gone`. `runPresetChoiceOf(record)` null -> `no-preset`.
3. List container -> `list-refused/container`. Exactly one state pre-read, `readRunState([])`:
   - `sealed` -> `sealed`;
   - `unreadable` -> `state-unreadable`;
   - `failed` -> `store-refused`;
   - `unsupported` -> no arm store, and caps are the defaults.

   Otherwise caps come from the state. A count of stored `run` entries (readable, paused, inert) >= `caps.maxSchedules` -> `max-schedules` (MC-13678).
4. Build the raw from the rule's members only: `{v:1, id, action:'run', target:{kind:'utility', conversationId}, trigger:{kind:'wall', time:{h,m}, repeat}, run:{presetId}, text, createdAt: now, updatedAt: now}` (MC-13207).
5. `d = await runArmHashOf(db, raw)`. `d.refusal` -> that reason (`assistant | no-preset | preset-refused | no-model`); `d.hash === null` -> `arm-failed`.
6. Supported -> `writeScheduleArm(id, makeArm(d.hash, now))`. Its answer maps per reason, and each mapping has its own row (F1):
   - `ok` -> armed;
   - `unsupported` -> disarmed, continue;
   - `sealed` -> `sealed`;
   - `unreadable` -> `state-unreadable`;
   - `failed` -> `arm-failed`.

   Only `ok` and `unsupported` go on to step 7. Unsupported page: skip the arm; the result is disarmed.
7. One synchronous step: re-check the fields with a fresh `now`, check the list is not a container and that the count is below maxSchedules, then `createSchedule(raw)`.
   - A refusal -> `list-refused` + `listReason`. An arm already written stays as a harmless orphan, as in createRemind.
   - `forbidden-member` -> `list-refused` with `console.error`.
8. `requestRescan()`.

**editRun** (also Turn on again; MC-13677 re-arms whatever the prior arm state was):
1. Fields as above. `liveViewOf(view)` must be a readable `run`; else `absent` or `not-editable`.
2. `getSavedConversation` undefined -> `conversation-gone`. The new `run.presetId = runPresetChoiceOf(record)` (MC-13679 session decision: refreshed); null -> `no-preset`.
3. Draft = `toPlainJson(live.raw)` with `applyRunEdit` (text, time, repeat, presetId; every other member kept), inside a try -> `edit-failed`. `d = await runArmHashOf(db, draft)`; a refusal maps as in create; hash null -> `arm-failed`.
4. Exactly one state pre-read, `readRunState([])`: `sealed`/`unreadable`/`failed` refuse as in create, with nothing written. If supported, then `writeScheduleArm` first, with the per-reason mapping of create step 6; any non-ok, non-`unsupported` answer -> nothing more is written and the item is unchanged. If unsupported -> disarmed.
5. Synchronous: `liveViewOf(view)` again -> `absent`. Then `try { updateSchedule(view, applyRunEdit) } catch { console.error; edit-failed }` (2280 G2 F2). A refusal -> `list-refused`.
   - Torn-edit consequence (E2): when step 5 refuses or throws after step 4 wrote the new arm, the stored item keeps its old definition. Its arm now holds the new definition's hash, so the runner reads it as disarmed and the listing shows it in `needs-confirmation`.
   - This is fail-safe, the same as editRemind (remindCommands.ts:257-274): nothing runs that the user did not confirm, and Turn on again re-arms the stored definition. T-E3 asserts it.

**setRunPaused.** A live-view check, then `setSchedulePaused` (scheduleStore.ts:177). No arm change: the hash ignores `paused` (scheduleArmHash.ts:33).

**deleteRun.** `deleteSchedule(view)` first, then a best-effort `writeScheduleArm(id, null)` (try/catch, log). The ledger entry is left.

**saveRunCaps.**
1. Validate all five first: `Number.isInteger(v) && min <= v <= max` from `CAP_RANGES`. Any failure -> `{reason:'caps-invalid', fields}`, with no state call.
2. Then `patchScheduleState`:
   - a stored `caps` that is present and not a plain object -> `patch: null` and `caps-unreadable` (MC-13679 session decision);
   - else `copyRecord(stored caps)` with the five set through `setMember`, as `patch: {set:{caps}}`.
3. Refusals map `sealed`, `unreadable -> state-unreadable`, `unsupported`, and `failed -> store-refused`.

**resetRunCaps.** The same step:
- `caps` absent -> `patch: null` (it never creates the file);
- non-object -> `caps-unreadable`;
- else copy without the five known names, and `set` it.

Nothing in the module names `runs`, `day`, `ledger`, `remind` or `arms` in a patch.

### 5. Copy keys (`language.scheduledRuns`; draft purpose, final words from the ui-copy pass)
Changed values: `reminders.title` and `settingsShellPageReminders` become "Reminders and scheduled runs" (en + 7 locales).

New keys:
- Headings, switch and banners: `remindersHeading`, `sectionTitle`, `switchLabel`, `switchLockedNote`, `offAppNote`, `stateUnreadableBanner`, `dayUnreadableBanner`, `sealedNote`, `empty`.
- Groups and row lines: `groupActive`, `groupPaused`, `groupNeedsConfirmation`, `groupNewer`, `needsConfirmationNote`, `newerNote`, `paused`, `nextAt(when)`, `lastDone(when)`, `lastFailed(when)`, `lastSkipped(when)`, `lastMissed(when)`, `lastRunning(when)`.
- Row actions: `edit`, `turnOnAgain`, `pause`, `resume`, `delete`, `deleteConfirm`.
- Utility button and card: `schedule`, `cardTitle`, `cardEditTitle`, `cardMessage`, `cardTime`, `cardRepeats`, `repeatOnce`, `repeatDaily`, `repeatWeekdays`, `repeatWeekly`, `cardDate`, `cardDays`, `runsWith(preset)`, `limitsInForce(tokens, minutes)`, `cardSave`, `cardCancel`, `saved`, `savedNotArmed`.
- Limits editor: `limitsTitle`, `capReplyTokens`, `capMinutes`, `capRunsPerDay`, `capTokensPerDay`, `capMaxSchedules`, `capRange(min, max)`, `capInvalid(min, max)`, `capStoredDefault`, `capStoredClamped`, `capsUnreadableNote`, `limitsSave`, `limitsReset`, `limitsSaved`.
- One `fail*` per `RunFailureReason` (E3 completes the list): `failEmptyText`, `failTextTooLong`, `failInvalidTime`, `failInvalidDays`, `failPast`, `failTooSoon`, `failConversationGone`, `failNoPreset`, `failAssistant`, `failPresetRefused`, `failNoModel`, `failMaxSchedules(max)`, `failStateUnreadable`, `failSealed`, `failUnsupported`, `failArmFailed`, `failListRefused`, `failAbsent`, `failNotEditable`, `failEditFailed`, `failCapsInvalid`, `failCapsUnreadable`, `failStoreRefused`, plus `failGeneric` as the fallback.

Reused: `reminders.conversationDeleted`, `reminders.untitledConversation`. Day initials and names come from `Intl`, as in `formatRemindDate` (remindCopy.ts:79-87).

## Expected files
See section 1:
- 1 engine line;
- 2 TS modules;
- 4 new Svelte components and 3 edited (CheckInput, RemindersSettings, UtilityScreen);
- en.ts + 7 locales;
- 10 test files: 9 new, 1 edited.

About 28 files.

## Invariants and compatibility
- I1 Nothing writes `runs` (MC-13670). `CheckInput` is disabled with no `onChange` writer.
- I2 A run item carries only `v,id,action,target,trigger,run{presetId},text,createdAt,updatedAt` (+`paused` through the list writer); never grant, handle, approval or alias (MC-13207).
- I3 Arm before item, for create and for edit. Each non-ok arm answer other than `unsupported` writes no item; `unsupported` saves the item disarmed.
- I4 One derivation (`runArmHashOf`) gives the arm hash for create, edit and the listing, and it equals the runner's (`readItem`, scheduledRun.ts:137-146) for every conversation state, deleted included.
- I5 Caps refuse on write and never clamp (MC-13673). Unknown `caps` members are kept. Reads show the `capsOf` effective values with notes (MC-13524).
- I6 Read-only paths (`readRunState`, `listRuns`, `prepareRun`, caps refusals, Reset on an absent file) never write `SCHEDULE_STATE_KEY` and never create the file. `day` is never written (MC-13675, MC-350).
- I7 Off app: no create, edit, pause or delete controls, no Limits and no switch; the list is read-only with no confirmation group (MC-13676, E1).
- I8 No format change. The state file stays v1 and the list envelope v1; `.bin`/`.rtb` are untouched (MC-175/223/774 unaffected).
- I9 Theme: no `data-part`; tokens from styles.css; `min-h-11`; `risu-focus-ring`.
- I10 Runner dormancy (E7): none of runCommands.ts, runCopy.ts, ScheduledRunsSection, ScheduledRunLimits, ScheduleRunCard, WeekStrip, RemindersSettings or UtilityScreen imports `scheduledRun` or `scheduledRunBoot` statically or dynamically. Today the only app loader is `bootstrap.ts:617` (a dynamic import of scheduledRunBoot), and scheduledRunBoot.ts:45 loads the runner on demand.
- I11 Save on the card is busy-guarded: a second press while a create or edit is pending starts nothing (E7).

## Acceptance scenarios
- **A1** Create on Tauri writes the arm, then the item. The row is in Active, for plain, Hybrid and bound-assistant conversations alike.
- **A2** Arm store unsupported: the item is saved and the row is in Needs confirmation (on the app). Off app the row is in Active, read-only.
- **A3** Arm refused for any reason (sealed, unreadable, failed), whether at the pre-read or at the arm write: no item, and the reason's error line.
- **A4** maxSchedules reached: refused, nothing written. A run added between the arm and the item also refuses.
- **A5** Edit or Turn on again re-arms, including a disarmed item. An arm refusal leaves the item and old arm unchanged. A `updateSchedule` throw -> `edit-failed`, the list is unchanged and the row reads Needs confirmation.
- **A6** Pause and Resume keep the arm; Delete removes the item and the arm.
- **A7** Caps:
  - out-of-range or non-integer values are refused per field and nothing is written;
  - a valid Save keeps unknown members;
  - Reset drops the five and keeps the rest;
  - an absent file stays absent on Reset.
- **A8** Day unreadable -> banner, and the file is never written.
- **A9** State unreadable -> banner, Limits read-only, no switch value, no confirmation group.
- **A10** Off app: the list is read-only, there is no confirmation group and no Schedule button in Utility.
- **A11** The page and nav label read "Reminders and scheduled runs"; the reminder part is unchanged.
- **A12** The switch is disabled, shows the stored value, and a click writes nothing.
- **A13** A created item runs under the real runner when the switch is seeded on in a test store.
- **A14** A run whose conversation was deleted shows "Conversation deleted", its group matches the runner's reading, and it has no Edit and no Turn on again.
- **A15** An assistant whose preset changed after creation makes the row read Needs confirmation, as the runner reads it.
- **A16** A double press on Save creates one run.

## Required tests
Class key:
- RR = regression reproducer.
- CG = compatibility guard (passes before and after; said so).
- NG = guard over new behaviour. On base it fails only because the module does not exist, which does not qualify as a reproducer; its evidence is the mutant kills.
- DG = diagnostic.

Command tests follow remindCommands.test.ts:1-108: the real list writer, the real state writer over `createMemoryByteStore` (src/ts/process/files/tests/memoryByteStore.ts), `appStore` mocked by kind, and `scheduleStore.updateSchedule` wrapped to throw on demand (:39-43).

One more pass-through wrapper (F1) is added to runCommands.test.ts: `vi.mock('../scheduleState', importOriginal)` with `writeScheduleArm` delegating to the original unless a one-shot `rig.armAnswer` is set. It is used only for the `sealed` and `unsupported` arm answers. The real module cannot answer those after a passing pre-read: `writeScheduleArm` checks the seal at its call and at chain entry, before its read (scheduleState.ts:169-175), and `clearScheduleArmsForRestore` seals synchronously (:318), so a hook during a read would seal the pre-read instead.

Hook recipes:
- **failed:** `store.failWrite = (key) => key === SCHEDULE_STATE_KEY ? new Error('disk full') : null`. The arm write throws, and `inChain` answers `failed` (scheduleState.ts:114-125). The pre-read never writes.
- **unreadable:** `store.failRead` counts reads of `SCHEDULE_STATE_KEY` from the start of the call. On the second read (the arm write's, scheduleState.ts:181) it puts `not json` bytes into `store.files` and returns null. The hook runs before `files.get` (memoryByteStore.ts:59-69).
- **order log:** `store.failWrite = (key) => { if (key === SCHEDULE_STATE_KEY) log.push(DBState.db.utilitySchedules); return null }`. The list writer replaces the array identity on every write (scheduleStore.ts:34-36, 42-44).
- **read-only check:** `store.writes.filter(k => k === SCHEDULE_STATE_KEY)` is empty (E7), in place of byte identity.

Every row below is DESIGNED, NOT DEMONSTRATED until run.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-C1 | [runCommands.test] A1 order: the order log shows the arm write saw the pre-call list identity, then the list grew; result `armed:true` | NG | n/a (module new) | memory store, kind tauri; conversation with `recordPresetOf(p1)` |
| T-C2 | [runCommands.test] I2: the created raw's key set equals the listed set exactly; nested `target/trigger/run` exact | NG | n/a | same |
| T-C3p | [runCommands.test] A3 at the pre-read: seeded seal (`clearScheduleArmsForRestore` before the call) -> `sealed`; bad bytes -> `state-unreadable`; no item; no state write | NG | n/a | `put` of bytes, as the harness does |
| T-C3f | [runCommands.test] A3 at the arm write: failWrite -> `arm-failed`, no item, list identity unchanged | NG | n/a | failed recipe |
| T-C3u | [runCommands.test] A3 at the arm write: second-read byte swap -> `state-unreadable`, no item | NG | n/a | unreadable recipe |
| T-C3s | [runCommands.test] A3 at the arm write: wrapper answers `sealed` after an ok pre-read -> `sealed`, no item | NG | n/a | wrapper |
| T-C3n | [runCommands.test] A2 mapping on Tauri: wrapper answers `unsupported` -> item saved, `armed:false` | NG | n/a | wrapper |
| T-C4 | [runCommands.test] A2: kind `node` -> item saved, `armed:false`, no state file | NG | n/a | kind node |
| T-C5 | [runCommands.test] Field refusals: empty, 4001 cp, bad time, weekly `[]`/`[1,1]`/`[7]`, past once, too soon; nothing written | NG | n/a | — |
| T-C6 | [runCommands.test] A4: `maxSchedules:2` with 2 run items -> `max-schedules`; 1 run + reminders -> allowed; an inert run and a paused run count (MC-13678) | NG | n/a | seeded list |
| T-C6b | [runCommands.test] A4 race: the order-log hook adds a run item while the arm is written -> refused at the re-check, no item | NG | n/a | hooked store |
| T-C7 | [runCommands.test] Preset source (MC-13679): `record.preset` id stored; a bound conversation stores the assistant's preset; unbound with `preset:null` -> `no-preset`; unreadable binding -> `assistant`; a record preset deleted from `taskPresets` -> `no-preset` (E3 `gone`) | NG | n/a | assistants as `{v:1,id:'a1',name:'A',presetId:'p2'}` (scheduleRunTarget.test.ts:125) |
| T-E1 | [runCommands.test] A5: editing a disarmed item writes a new arm; the edited row lists `active`; the stored arm hash equals `scheduleArmHash(stored raw, scheduleRunModel(db, p))` computed in the test from the producers | NG | n/a | — |
| T-E1o | [runCommands.test] A5 order: the order log shows the arm write saw the pre-edit list identity; the identity changes after | NG | n/a | order log |
| T-E2f | [runCommands.test] Edit arm `failed` (failWrite, after an ok pre-read) -> `arm-failed`; item deep-equal and list identity unchanged; old arm unchanged | NG | n/a | failed recipe |
| T-E2u | [runCommands.test] Edit arm `unreadable` at the second read -> `state-unreadable`; item unchanged | NG | n/a | unreadable recipe |
| T-E2s | [runCommands.test] Edit with the wrapper answering `sealed` -> `sealed`; item unchanged | NG | n/a | wrapper |
| T-E3 | [runCommands.test] E2 torn edit: `updateSchedule` throws -> `edit-failed`, no rejection, stored item deep-equal; `listRuns` puts it in `needs-confirmation` | NG | n/a | wrapped mock |
| T-P1 | [runCommandsParity.test] A13/I4. Setup (E5): `setup({armed:false})`, then `appendUserTurn(CONVERSATION_ID, turn, recordPresetOf(p1))`. Then `createRun` with `now = clock.now` and a daily time 10 minutes ahead in UTC. Move `clock.now` 1 minute past that slot and run a pass. Assert on the new id's ledger entry only (`claimed`/`done`, not `skipped` or unarmed); `r1` is ignored. Variants: `conversationExtra:{mode:'hybrid'}`; bound `assistantId:'a1'` whose preset `p2` has a different `model` from p1 | NG (L4) | n/a | scheduledRunHarness.ts `setup` (:142-191) |
| T-D1 | [runCommands.test] A6: pause keeps the arm and hash; delete removes the item and the arm; the ledger entry is left | NG | n/a | — |
| T-K1 | [runCommands.test] A7: out of range (each bound -1/+1), non-integer, NaN -> `caps-invalid` with exactly the bad fields; no `SCHEDULE_STATE_KEY` in `store.writes`; absent stays absent | NG | n/a | — |
| T-K2 | [runCommands.test] A valid Save keeps `caps.extra`, `runs`, `day`, `ledger`, `remind`, `arms` and an unknown top-level member byte-equal | NG | n/a | real-shaped state written through `writeScheduleArm` + `patchScheduleState` (MC-329) |
| T-K3 | [runCommands.test] Reset: the five are removed and `extra` kept; an absent file stays absent with no write; non-object caps -> `caps-unreadable` with no write | NG | n/a | — |
| T-S1 | [runCommands.test] `readRunState` on an absent file -> no file created; on a present file -> no `SCHEDULE_STATE_KEY` in `store.writes` | NG | n/a | — |
| T-S2 | [runCommands.test] `day` malformed -> `dayUnreadable` true, no write; capNotes `default` for `"x"`, `clamped` for 99 runsPerDay and 2.5, null when absent | NG | n/a | — |
| T-S3 | [runCommands.test] Every writer leaves `runs` exactly as stored (`{on:false, flag:'x'}` kept; absent stays absent) | NG | n/a | — |
| T-S4 | [runCommands.test] `readRunState(items).views` equals `createStateFileClaimPort(...).snapshot(items).views` for armed, wrong-hash, opaque and run entries | CG (equal before and after any engine edit) | n/a | — |
| T-L1 | [runCommands.test] `listRuns` groups when `state.ok` (inert -> newer, paused, unarmed, armed); `nextAt` via dueSlot; reminders excluded; no state write | NG | n/a | — |
| T-L2 | [runCommands.test] F2/A1: `createRun` then `listRuns` -> the new entry is in `active` with a non-null `nextAt`, for (a) a plain Utility conversation, (b) a Hybrid conversation, (c) a bound conversation whose assistant preset `p2` differs from `record.preset` p1 in `model` | NG | n/a | presets p1/p2 with distinct `model`; assistant as T-C7 |
| T-L3 | [runCommands.test] A15: after T-L2(c), set the assistant's `presetId` to `p3` (another `model`) -> `listRuns` puts the entry in `needs-confirmation`; `runArmHashOf` gives the hash `scheduleArmHashInput` + sha256 gives for p3's model, as the runner does | NG | n/a | same |
| T-L4 | [runCommands.test] A14: create on an unbound conversation, delete the conversation (conversation writer, tombstone) -> entry `conversationGone: true`, group `active` (the runner hashes with `run.presetId`, mode utility, no assistant); the same on a bound conversation | NG | n/a | conversation writer's delete |
| T-L5 | [runCommands.test] E1: kind `node` -> every entry is in `active`, `paused` or `newer`, never `needs-confirmation`, `nextAt`/`last` null; seeded unreadable file -> the same, `state.ok === false` | NG | n/a | — |
| T-G1 | [runDormancy.test] I10: the value and dynamic import specifiers of runCommands.ts, runCopy.ts and the five Svelte files (script blocks) never match `/(^|\/)scheduledRun(Boot)?$/`. The scanner allows leading whitespace (`^\s*import`), because Svelte script imports are indented and the scanner of scheduleModuleGraph.test.ts:18-29 anchors at column 0. A probe row proves the scanner sees an indented import and skips `import type` | NG | n/a | source reads, as scheduleModuleGraph.test.ts |
| T-Y1 | [runCopy.test] Every `RunFailureReason` maps to its own non-empty key (including `invalid-days`, `edit-failed`, `unsupported`, `caps-invalid`, `caps-unreadable`); formatters use `Intl` | NG | n/a | — |
| T-R1 | [RemindersSettings.svelte.test] A11: the h2 text equals `language.reminders.title`, and that value is "Reminders and scheduled runs"; existing rows unchanged | RR, DESIGNED, NOT DEMONSTRATED | base 2c71d8c8e: the value assertion fails ("Reminders") | existing harness + section stub |
| T-R2 | [CheckInput.disabled.svelte.test] A12: `disabled` -> the input is `disabled` and a click fires no `onChange`; without the prop, unchanged | RR for the disabled half, CG for the default half, DESIGNED, NOT DEMONSTRATED | base: `input.disabled` false (prop ignored) | mount |
| T-U1 | [UtilityScreen.schedule.svelte.test] A10: `runsSupported` true + saved -> Schedule button, which opens the card stub with the id, `aria-pressed`; false -> no button; unsaved -> disabled; Hybrid saved -> button (MC-13678) | RR for "no button on base", DESIGNED, NOT DEMONSTRATED. Risk: mocking a module absent on base may fail at resolution, which would not qualify. | base: button query null | remindMe setup (UtilityScreen.remindMe.svelte.test.ts:1-60), card stubbed |
| T-W1 | [ScheduleRunCard.svelte.test] Fields sent per repeat kind; weekly toggles `aria-pressed` and need at least one day; error text per code; Save calls `createRun`/`editRun`; toast + close; `runsWith` line | NG | n/a | commands mocked |
| T-W1b | [ScheduleRunCard.svelte.test] A16/I11: with `createRun` held on a deferred promise, two Save clicks -> one call; Save is `disabled` while pending and re-enabled after a failure | NG | n/a | deferred mock |
| T-W2 | [ScheduledRunsSection.svelte.test] States 1-9 by a scripted `listRuns`. Off app has no buttons and no switch. Not-ok states render no CheckInput and no `scheduled-runs-group-needs-confirmation`. Delete asks `alertConfirm`. Turn on again calls `editRun` with the stored fields. A `conversationGone` row shows `reminders.conversationDeleted` and has no Edit or Turn on again. No element writes `runs`. | NG | n/a | commands mocked, jsdom |
| T-W3 | [ScheduledRunLimits.svelte.test] Range hints; `aria-invalid` + `aria-describedby` on refused fields; notes for stored default and clamped values; Reset calls `resetRunCaps` | NG | n/a | — |
| T-X1 | [existing suites] CG, pass before and after, unchanged (E4): `src/lang/localeParity.test.ts`; `Settings.back`, `.connections`, `.iconNames`, `.lite`, `.statistics` (`src/lib/Setting/*.svelte.test.ts`); `DataShellPage`, `DisplayShellPage`, `SettingsShellPage.modes`, `.nativePages`, `.startupResume` (`src/lib/SettingsShell/`); `themePack/settingsParts`, `areaParts`, `settingsCriticalClosure`, `overlayVocabulary`; `UI/GUI/focusRingSweep`; the three Settings mock suites; the `UtilityScreen.*.svelte.test.ts` files (button hidden there: kind not tauri); `scheduleModuleGraph.test.ts` | CG | pass before and after | unchanged |

## Mutants to kill
Mutants run on scratch copies outside the repository (ownership.md); results go to the impl report.

| id | mutation (one new rule broken) | repository test that must fail |
|---|---|---|
| M1 | createRun writes the item before the arm | T-C1, T-C3f |
| M2 | an `unsupported` arm answer refuses creation | T-C3n, T-C4 |
| M3 | `sealed`/`unreadable`/`failed` arm answers treated like `unsupported` | T-C3f, T-C3u, T-C3s |
| M3b | only an arm-answer `sealed` mapped to `unsupported` | T-C3s |
| M3c | only an arm-answer `unreadable` mapped to `unsupported` | T-C3u |
| M4 | maxSchedules check removed, or `>` for `>=` | T-C6 |
| M5 | count excludes inert or paused runs, or includes reminders | T-C6 |
| M6 | post-arm re-check of the count removed | T-C6b |
| M7 | builder adds a member (e.g. `zone`, `conversationTitle`) | T-C2 |
| M8 | `runArmHashOf` hashes without `model` (all three callers at once) | T-P1 |
| M9 | editRun keeps editRemind's "re-arm only if armed" | T-E1 |
| M10 | editRun writes the item before the arm | T-E2f, T-E1o |
| M10b | editRun maps an arm-answer `failed` to continue disarmed | T-E2f |
| M11 | try/catch around `updateSchedule` removed | T-E3 |
| M12 | caps Save builds a fresh object (drops `extra`) | T-K2 |
| M13 | caps Save clamps instead of refusing | T-K1 |
| M14 | caps Save accepts non-integers | T-K1 |
| M15 | caps Save writes the valid fields when one is invalid | T-K1 |
| M16 | Reset writes `caps` when absent (creates the file) | T-K3 |
| M17 | non-object `caps` replaced | T-K3 |
| M18 | `readRunState` returns a non-null patch (also the variant that returns the unchanged state as `set`) | T-S1 |
| M19 | `dayUnreadable` constant false | T-S2, T-W2 |
| M20 | any writer sets `runs` | T-S3 |
| M21 | deleteRun skips the arm drop | T-D1 |
| M22 | section renders Edit/Delete or Limits when unsupported | T-W2 |
| M23 | Schedule button shown when `runsSupported` is false | T-U1 |
| M24 | CheckInput ignores `disabled` | T-R2 |
| M25 | `readRunState` view ignores the hash (any arm counts) | T-S4 |
| M26 | listRuns computes its hash locally without `model` (`scheduleArmHash(raw)`) instead of `runArmHashOf` | T-L2 |
| M26b | listRuns resolves `run.presetId` directly, ignoring the binding | T-L3 |
| M27 | `runArmHashOf` refuses (null hash) when the conversation is gone, instead of the runner's `run.presetId` branch | T-L4 |
| M28 | a not-ok state read groups unarmed rows as `needs-confirmation` | T-L5, T-W2 |
| M29 | card Save has no busy guard | T-W1b |
| M30 | runCommands.ts gains a static `import ... from './scheduledRun'` | T-G1 |
| M31 | `resolvePresetCopy` `gone` mapped to `preset-refused` | T-C7 |
| M32 | a `conversationGone` row offers Turn on again | T-W2 |

## 8. Implementation steps (one Sonnet coder each, in order, one writer at a time)
1. Engine export + `runCommands.ts` + T-C*, T-E*, T-P1, T-D1, T-K*, T-S*, T-L*, plus T-G1 for runCommands.ts. Mutants M1-M21, M25-M27, M28 (command half), M30, M31. Gate 2 by opus-reviewer: the changed contract is the arm/item commit order and the state-file writes.
2. `runCopy.ts`, the en.ts group and the two renamed values, and T-Y1 (ui-copy skill loaded). T-G1 gets the runCopy.ts row.
3. CheckInput `disabled`, WeekStrip, ScheduleRunCard, T-R2, T-W1, T-W1b, and T-G1 rows for WeekStrip and ScheduleRunCard. M24, M29.
4. ScheduledRunsSection, ScheduledRunLimits, the RemindersSettings edits and its test stub, T-R1, T-W2, T-W3, and the T-G1 rows. M22, M28 (section half), M32.
5. UtilityScreen button, T-U1, and the T-G1 row. M23.
6. Translator: the 7 locales for the new group and the two renamed values (MC-058; preserve the maintainer's ko edits); localeParity.
7. Targeted runs: `src/ts/process/utility/schedules src/lib/Setting src/lib/Utility src/lib/UI src/lib/SettingsShell src/ts/themePack src/lang`, then `pnpm check`. An optional Note 9 visual check of the section at 360 px (Note 9 playground rules), if Gate 2 asks.

## Risks and trade-offs
- **R1 Hash drift.** The recipe is copied into one function, `runArmHashOf`, not shared with the runner. Sharing would need an engine change; the maintainer ruled this ticket UI only and the orchestrator declined the helper extraction. Three tests guard against drift:
  - T-P1 runs the real runner against a UI-created item (plain, Hybrid, bound).
  - T-L2/T-L3/T-L4 pin the listing to the same derivation, including the binding and the conversation-deleted branch.
  - T-S4 pins the view logic to `snapshot`.

  Because create, edit and listing share `runArmHashOf`, a later runner change to `readItem` that the copy does not follow turns T-P1 red for all three at once. The residual is a runner change in a branch T-P1 does not exercise (for example a refused binding), which the copy would miss until a test covers it. That residual is accepted.
- **R2 Two reads per refresh.** One is the `listRuns` state read plus one `sha256` per run item; the other is `listRemind`. The 30 s tick doubles them. maxSchedules bounds the item count; acceptable on the Note 9.
- **R3 Orphan arm.** When the item write refuses after the arm write, the arm stays (as in createRemind). It is harmless: it never fires without an item.
- **R4 Torn edit (E2).** The old item reads Needs confirmation until Turn on again. This is fail-safe and asserted in T-E3.
- **R5 Flat outline.** The existing h3 section headings of RemindersSettings sit beside the new h3 "Reminders". Changing them to h4 would break RemindersSettings.svelte.test.ts:179, so they stay flat.
- **R6 Button timing.** The Utility button appears after an async support check (one frame). Off app it never appears.
- **R7 Unreadable entries.** These stay in the reminders section only, so the run section never shows them twice.
- **R8 Test wrapper.** The `writeScheduleArm` wrapper in T-C3s/T-C3n/T-E2s is a seam over a real module, not a real seal. The real seal is covered at the pre-read (T-C3p), and the wrapper only selects the answer the command must map.
- **R9 Wider Settings graph.** The ten unmocked Settings suites now import `utilityConversation.svelte.ts` through runCommands (E4). If one fails at import, the fix is a stub mock of ScheduledRunsSection in that suite (a test-only change), not a change to the component graph.

## Finding dispositions
Gate 1 round 1 disposition (g1-r1.md, opus-reviewer):

| finding | disposition | where in r2 |
|---|---|---|
| F1 edit order unguarded; T-C3 per-reason mapping not observable | ADDRESSED: failWrite, second-read byte swap and pass-through wrapper recipes; order log for edit; M10 killed by T-E2f and T-E1o; M3b and M3c named | section 4 create step 6 / edit step 4; Required tests hook recipes, T-C3p/f/u/s/n, T-E1o, T-E2f/u/s; Mutants M3, M3b, M3c, M10, M10b; R8 |
| F2 listing hash unspecified | ADDRESSED: one internal `runArmHashOf(db, raw)` copying scheduledRun.ts:137-146, including the deleted-conversation branch, used by create, edit, prepareRun and listRuns; create-then-list rows; conversation-deleted rows show `reminders.conversationDeleted` with no Edit or Turn on again | section 2, section 3 row title/actions, I4, A1, A14, A15, T-L2/T-L3/T-L4, M26, M26b, M27, M32 |
| Simpler path (advisory): extract a helper from `readItem` into scheduleRunTarget.ts | REBUTTED with source: MC-13674 ("#2318 stays UI only") and the orchestrator's arbitration keep `CAP_RANGES` as the only engine touch. R1 drift is guarded by T-P1 + T-L2/T-L3/T-L4 + T-S4. The reviewer's next round answers ACCEPTED or NOT ACCEPTED. | R1, Summary |
| E1 grouping and switch when the state read is not ok | ADDRESSED: not-ok reads group only active/paused/newer, with no confirmation note, no Turn on again and no Next/Last; unreadable, sealed and failed show no switch value | section 3 state 2, grouping table; I7; T-L5, T-W2; M28 |
| E2 torn edit | ADDRESSED: consequence stated and asserted | section 4 edit step 5; R4; T-E3 |
| E3 type and copy lists; `gone` | ADDRESSED: `unsupported` added to `RunFailureReason`; `failInvalidDays`, `failEditFailed` (and `failUnsupported`, `failCapsInvalid`, `failCapsUnreadable`) added; `gone` -> `no-preset` | section 2, section 5, T-Y1, T-C7, M31 |
| E4 registry and test-impact claim | ADDRESSED: the ten unmocked suites plus settingsParts, areaParts, focusRingSweep and overlayVocabulary named as CG | section 1 note, T-X1, R9 |
| E5 T-P1 fixture | ADDRESSED: c1 given a preset through `appendUserTurn(..., recordPresetOf(p1))`; only the new item's ledger entry asserted; clock moved past the slot; M8's screen-selection half dropped | T-P1, M8 |
| E6 L3 disposition | ADDRESSED: L3 moves with the engine ticket under MC-13670 | Requirements and scope, Out |
| E7 test strength and small gaps | ADDRESSED: no `SCHEDULE_STATE_KEY` in `store.writes` for read-only paths; busy guard on the card's Save; runner-dormancy invariant and test; status line and Open items replaced with the resolutions | I6, I10, I11; T-S1, T-K1, T-K3, T-L1, T-L5, T-W1b, T-G1; M29, M30; line 1; Open items |

Revision 1 product questions, all resolved:

| Q | resolution | source |
|---|---|---|
| Q1 Hybrid gets Schedule | yes | MC-13678 |
| Q2 preset a new run stores | `record.preset`, or the bound assistant's preset when bound | MC-13679 session decision |
| Q3 Edit refreshes the preset | yes (Edit and Turn on again) | MC-13679 session decision |
| Q4 non-object caps | kept; Save and Reset refuse; defaults shown with a note | MC-13679 session decision |
| Q5 last outcome detail | state and time only | MC-13679 |
| Q6 maxSchedules count | every stored run (readable, paused, newer) | MC-13678 |
| Q7 restore notices | unchanged; action labelled "Turn on again" | MC-13679 |

## Premises
REOPENED for this revision (primary source read at 2c71d8c8e):
- **Runner recipe.** `readItem` (scheduledRun.ts:124-148): the deleted branch uses `run.presetId`, mode `utility` and no assistant. The runner hashes `sha256Hex(input)` (:647-654).
- **Hash function.** `scheduleArmHash` = sha256 of `scheduleArmHashInput`, which drops `paused`/`updatedAt` (scheduleArmHash.ts:26-56).
- **Target functions.** `schedulePresetId` and `scheduleBoundAssistant` (scheduleRunTarget.ts:22-45). `resolvePresetCopy` answers `gone` with no text (utilityConversation.svelte.ts:1114-1129).
- **Conversations.** `getSavedConversation` is synchronous and undefined for absent, tombstoned or placeholder conversations (conversationStore.ts:76-82). `recordPresetOf` is at :215 and `appendUserTurn` at :333. The reminders use the same undefined test for `conversationDeleted` (RemindersSettings.svelte:107-114).
- **Store hooks.** memoryByteStore `failWrite`/`failRead`/`writes` semantics (src/ts/process/files/tests/memoryByteStore.ts:26-39, 58-80).
- **State module.**
  - `inChain` maps a throw to `failed` (scheduleState.ts:114-125).
  - `writeScheduleArm` checks the seal before its read (:168-196).
  - `patchScheduleState` checks the seal after its read, and a null patch writes nothing (:215-259).
  - `clearScheduleArmsForRestore` seals synchronously (:317-356).
- **List writer.** It replaces the array identity on every write (scheduleStore.ts:34-44, 134-198).
- **Test precedents.** The remindCommands.test partial-mock pattern (:39-43) and the failWrite -> `arm-failed` precedent (:176-178). Harness setup: `preset: null`, `r1` always seeded, `runs:{on:true}` (scheduledRunHarness.ts:142-191). The assistant fixture shape (scheduleRunTarget.test.ts:125).
- **Static importers of scheduledRun/scheduledRunBoot.** Only `bootstrap.ts:617` (dynamic), `scheduledRunBoot.ts:45` (dynamic) and tests. Grep `from '...scheduledRun(Boot)?'|import('...scheduledRun` over `src`: 9 hits, all listed, COMPLETE for that query. The module-graph scanner anchors at column 0 (scheduleModuleGraph.test.ts:18-29).
- **Leftovers.** STAGE_HANDOFF 2302 leftovers L1-L7 (:33).
- **CG suites.** The E4 suites exist at the named paths. `Settings.focus` and `settings.wholeReadQueue` do not import Settings.svelte or RemindersSettings (grep: 0 hits).

INHERITED FROM r1 (reopened there and confirmed by the g1-r1 contract table):
- createRemind order and editRemind's wrap;
- capsOf/dayOf/CAP_RANGES;
- the snapshot shape (scheduleClaimPort.ts:378-397);
- dueSlot inputs (scheduledRun.ts:668-671);
- the run rule shape (scheduleRunRule.ts:57-75);
- `updateSchedule` throws through `change`;
- CheckInput has no `disabled` and no caller passes it;
- `reminders.title` users;
- the RemindersSettings test id and h3 counts;
- the three stubbing Settings files.

INHERITED FROM SIZING: Settings shell registration (settingsPages.ts:62), the icon, the en.ts restore texts (:5655-5685), list limits of 96 KiB and 4000 cp.

## Open items
- **Product questions.** None open. Q1-Q7 are resolved as in the table above.
- **Plan detail, not product.** Hiding Next and Last on rows when the state read is not ok follows from E1: arms and ledger are unknown there. The orchestrator may override it without a plan revision; it changes only T-L5 and T-W2.
- **No location survey needed.**
- **Artifacts.** This file only: `C:\Users\yor42\AppData\Local\Temp\schedui\PLAN-r2.md`. No repository writes and no git or index operations. Commands were reads, greps, and a PowerShell listing and line split of repository files.


## Gate 1 round 2 amendments (binding, orchestrator, 2026-12-19)

Round 2 (`g1-r2.md`, opus-reviewer) found round 1 F1, F2 and E1-E7 resolved and accepted the declined-helper rebuttal. Its findings are folded in here. They override any line above that disagrees.

- **N1 (SUBSTANTIVE).** In step 3, for a saved conversation, `runArmHashOf` resolves the preset only with `schedulePresetId(saved.record, raw.run.presetId)`, as `scheduledRun.ts:139` does. The deleted branch stays `{ok:true, presetId: raw.run.presetId}`. `runArmHashOf` never reads `runPresetChoiceOf` or `record.preset`. `runPresetChoiceOf` is used only to choose a stored or probe `run.presetId` (createRun, editRun, prepareRun), never inside `runArmHashOf`.
  - New row **T-L6** (the E1 row T-L5 above stays as it is, and it still kills M28's command half): an unbound conversation. Create on p1, then `appendUserTurn(..., recordPresetOf(p2))` with p2 of a different `model`. `listRuns` puts the entry in group `active` with `presetName` equal to p1's name.
  - T-P1 variant **T-P1b**: the same later send, then the runner pass. The new item's ledger entry is `done`.
  - New mutant **M26c**: `runArmHashOf` takes the preset from `runPresetChoiceOf(record)`/`record.preset`. T-L6 kills it.
- **Mechanism reconsidered at the second reject (AGENTS.md).** Both rejects are one class: the UI copies the runner's hash recipe. Extracting a shared engine helper stays declined because the maintainer ruled the ticket UI only (MC-13674). The class is guarded by T-P1, T-P1b and T-L2 to T-L5, which compare the copy against the real runner. If a third round finds the same class, the plan escalates to `senior-advisor` and the maintainer is asked about the helper.
- **N2.** runCommands.test uses `scheduledRun.test.ts:12-37` as its mock base (request, tauriByteTransport, globalApi, saveLoop, saveAck), with `setConversationHooks` and `createConversation` as in `scheduledRunHarness.ts:154-173`. Reusing the harness setup is allowed. The remindCommands.test mock set alone is not enough.
- **N3.** On the app, when the state read is `unreadable`, `sealed` or `failed`, Pause/Resume and Delete stay available, because they touch only the list. Delete's arm drop stays best effort. Edit and Turn on again are hidden, because they need an arm write. `unsupported` (off the app) stays read-only (MC-13676). T-W2 covers both.
- **N4.** A row whose ledger entry is `'opaque'` shows no Next and no Last, only the note that the run's data comes from a newer version (`newerNote`). The runner skips such items (`scheduledRun.ts:664-666`). T-L1 covers it.
- **N5.** `applyRunEdit` edits `trigger.repeat` in place. It sets `kind`, removes the old kind's own member (`date` or `days`) when the kind changes, and keeps unknown members, mirroring `applyEdit` (`remindCommands.ts:140-149`). A T-E row covers weekly to daily (no `days` left) and once to weekly (no `date` left), with an unknown repeat member kept.
- **N6.** T-S4 maps the snapshot's `arm?.at ?? null` to `armAt` before comparing views.

## Gate 1 round 3 editorials (binding, orchestrator, 2026-12-19)

Round 3 (`g1-r3.md`, opus-reviewer) returned [EDITORIAL]. E-A and E-B are applied in the round 2 amendment text above: the new row is T-L6, and the `runPresetChoiceOf` and deleted-branch wording is fixed.

- **E-C.** New row **T-E7**:
  1. In an unbound conversation, create a run on p1, then `appendUserTurn(..., recordPresetOf(p2))`, where p2 has another `model`.
  2. Call `editRun` with the fields unchanged.
  3. Assert that the stored `run.presetId` is p2, that `listRuns` gives `active` with `presetName` set to p2's name, and that the arm hash equals `scheduleArmHash(stored raw, scheduleRunModel(db, p2))`.

  Bound variant: the assistant preset changes from p2 to p3, then Turn on again stores p3. New mutant **M9b**: edit keeps the stored `run.presetId`. T-E7 kills it. The card in edit mode and in Turn on again mode takes its "Runs with" line from `prepareRun(conversationId)`, so it shows the preset that Save will store. T-W1 asserts that.
- **E-D.** The torn-edit consequence (section 4 edit step 5, R4) holds only when the new hash differs from the stored item's hash. A Turn on again whose fields and refreshed preset are unchanged writes the same hash. After an `updateSchedule` throw, that row reads `active` while the card shows `edit-failed`. This is fail-safe: the person confirmed exactly that definition. T-E3 asserts the definition-changing case only.

Gate 1 result: round 3 [EDITORIAL], with all editorials applied above. The plan is approved for implementation.