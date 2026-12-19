STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2318 scheduled-runs UI: implementation plan, revision 1 (designer)

## Summary
- UI only on worktree `schedui` at origin/main 2c71d8c8e (clean apart from this ticket's untracked `Agents/mc/schedui.md`, `Agents/stages/2318/`). One engine touch: `export` on `CAP_RANGES` (scheduleLedger.ts:37).
- One new command module `runCommands.ts` holds every writer (create, edit/confirm, pause, delete, caps save/reset) and one read-only state read (switch, caps, day, arms, ledger) built on `patchScheduleState` with a `null` patch (scheduleState.ts:238-240 writes nothing). No port construction, no `runs` write.
- Arm hash recipe copied from the runner's `readItem` (scheduledRun.ts:137-146) and pinned by a parity test that runs the real runner against an item the command created.
- Four new Svelte components (section, limits, set-time card, week strip), additive `disabled` prop on `CheckInput`, a Schedule button in UtilityScreen, new `language.scheduledRuns` group, two renamed values.
- Seven product questions in Open items (preset source, Hybrid, edit refreshes preset, non-object caps, outcome reasons, maxSchedules count, restore-notice wording). Each has a recommended option. The plan uses the recommended options, so a different answer changes only the named rows.
- Gate 2 for step 1 (persisted state writers, arm/item order) should be opus-reviewer (critical contract: commit order of arm and item, writes to the state file).

## Requirements and scope
In: Settings section (S1-S2), Limits editor (S3), set-time card (S4) for create/edit/confirm, Utility Schedule button, page rename (MC-13671), off-app read-only (MC-13676 reading), day-unreadable banner (MC-13675), maxSchedules at creation (L6), updateSchedule wrap (2280 G2 F2), R5/E7 disposition, locales via translator.
Out: writing `runs` (MC-13670), outcome events/strip/toasts and durable report-once (L2), Run now/Done by you (L7, MC-13674), DV-1..DV-6 (moved with the engine ticket per MC-13670 records reading), Node state file (MC-13676), theme parts (none added), ledger pruning on delete (claim-port-owned member).

## Approach and stages

### 1. Files (owner step in brackets)
| File | Kind | Step |
|---|---|---|
| src/ts/process/utility/schedules/scheduleLedger.ts | `const CAP_RANGES` -> `export const`; nothing else | 1 |
| src/ts/process/utility/schedules/runCommands.ts | new: writers + read | 1 |
| src/ts/process/utility/schedules/tests/runCommands.test.ts | new | 1 |
| src/ts/process/utility/schedules/tests/runCommandsParity.test.ts | new (runner harness) | 1 |
| src/ts/process/utility/schedules/runCopy.ts | new: code -> copy, formatters (pattern remindCopy.ts) | 2 |
| src/ts/process/utility/schedules/tests/runCopy.test.ts | new | 2 |
| src/lang/en.ts | `scheduledRuns` group after `reminders` (en.ts:4946-5016); values of `reminders.title` (:4947) and `settingsShellPageReminders` (:157) | 2 |
| src/lib/UI/GUI/CheckInput.svelte | optional `disabled?: boolean` forwarded to the input, `cursor-not-allowed opacity-60` when set | 3 |
| src/lib/UI/GUI/CheckInput.disabled.svelte.test.ts | new | 3 |
| src/lib/Utility/WeekStrip.svelte | new: read-only strip or toggle picker | 3 |
| src/lib/Utility/ScheduleRunCard.svelte (+ .svelte.test.ts) | new: S4 | 3 |
| src/lib/Setting/Pages/ScheduledRunsSection.svelte (+ .svelte.test.ts) | new: S1/S2 | 4 |
| src/lib/Setting/Pages/ScheduledRunLimits.svelte (+ .svelte.test.ts) | new: S3 | 4 |
| src/lib/Setting/Pages/RemindersSettings.svelte | h3 "Reminders" heading after the h2, `<ScheduledRunsSection />` at the end | 4 |
| src/lib/Setting/Pages/RemindersSettings.svelte.test.ts | add a stub mock of ScheduledRunsSection (as UtilityScreen.remindMe mocks ReminderEditor) and one title row | 4 |
| src/lib/Utility/UtilityScreen.svelte | Schedule button beside Remind me (:700), card below (:708-710) | 5 |
| src/lib/Utility/tests/UtilityScreen.schedule.svelte.test.ts | new | 5 |
| src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts | translator (MC-058) | 6 |
No change: areaParts.ts, lint registries, settingsPages.ts, the three Settings mock files (they stub RemindersSettings whole: schemeHostCensus.svelte.test.ts:118, escapeWalk.settings.svelte.test.ts:100, settingsRegistryRoots.svelte.test.ts:97).

### 2. Module API (runCommands.ts; signatures, no code)
- `RunDeps { now(): number; zone(): string; newId(): string }`, `defaultRunDeps()` (Date.now, `localZone` remindRuntime.ts:19, `randomUuid`).
- `RunRepeatInput = {kind:'once', date} | {kind:'daily'} | {kind:'weekdays'} | {kind:'weekly', days:number[]}`; `RunInput = {text, h, m, repeat}`.
- `RunFailureReason` = `empty-text | text-too-long | invalid-time | invalid-days | past | too-soon | conversation-gone | no-preset | assistant | preset-refused | no-model | max-schedules | state-unreadable | sealed | arm-failed | list-refused | absent | not-editable | edit-failed | caps-invalid | caps-unreadable | store-refused`; `RunFailure = {ok:false, reason, listReason?: ScheduleRefusal, presetText?: string, fields?: (keyof ScheduleCaps)[]}`.
- `runsSupported(): Promise<boolean>`: dynamic `getAppStoreKind()` === 'tauri', any throw false. Same predicate `patchScheduleState`/`writeScheduleArm` answer `unsupported` on (scheduleState.ts:176-178, 226-228), so it is the snapshot answer, not a platform sniff (DESIGN P3).
- `readRunState(items: {id, armHash: string|null}[]): Promise<RunStateRead>`: one `patchScheduleState` step returning `patch: null`. Answers `{ok:true, switchOn, caps: ScheduleCaps, capNotes: Record<cap, 'default'|'clamped'|null>, capsShape: 'absent'|'object'|'unreadable', dayUnreadable: boolean, views: Map<id, {armAt: number|null, entry: ScheduleRunEntry|'opaque'|null}>}` or `{ok:false, reason: 'sealed'|'unsupported'|'unreadable'|'failed'}`. Built only from exports: `capsOf`, `dayOf`, `ledgerOf`, `ownMember`, `readRunEntry`, `isRecord` (scheduleLedger.ts), `isArmed` (scheduleArmHash.ts:59), `CAP_RANGES`. switchOn = `isRecord(runs) && runs.on === true`, as scheduleClaimPort.ts:396. View logic mirrors `snapshot` (scheduleClaimPort.ts:379-396); parity row T-S4 pins it.
- `runTargetOf(conversationId, itemPresetId|null): RunTarget` = `{ok:true, presetId (item's), runPresetId, presetName, model} | RunFailure` with the runner's recipe: `getSavedConversation` -> `schedulePresetId(record, itemPresetId)` -> `scheduleBoundAssistant` -> `resolvePresetCopy(db, id, {kind:'mode', mode, assistant})` (utilityConversation.svelte.ts:1125) -> `scheduleRunModel(db, found)`. Item preset id when creating: `record.preset?.id`, else the bound assistant's `presetId` (Open Q2).
- `prepareRun(conversationId): Promise<{ok:true, presetName, caps} | RunFailure>` for the card's "Runs with" and limits line.
- `createRun(input & {conversationId}, deps?)`: `{ok:true, id, armed}` or failure. `editRun(view, input, deps?)`: `{ok:true, armed}` or failure (also Confirm). `setRunPaused(view, paused)`, `deleteRun(view)`: `{ok:true}` or failure.
- `listRuns(deps?): Promise<RunListing>` = `{state: RunStateRead, listUnreadable, entries: RunListEntry[]}`; entry = `{view, fields: RunFields|null, title, presetName|null, group: 'active'|'paused'|'needs-confirmation'|'newer'|'unreadable', nextAt: number|null, last: ScheduleRunEntry|null}`. Only views whose envelope action is `run` (readable or inert) are taken. Unreadable entries have no envelope and stay in the reminder section only (remindCommands.ts:341), so nothing is listed twice.
- `saveRunCaps(values: Record<keyof ScheduleCaps, number>)`, `resetRunCaps()`: `{ok:true}` or failure.
- `readRunFields(raw)`: id, conversationId, presetId, text, h, m, repeat (`readWallTrigger`, scheduleDue.ts:166).

### 3. State to data (DESIGN S1 states)
| State (data-testid) | Source |
|---|---|
| 1 Loading (nothing rendered) | `listing === null` until first `listRuns` answers; refresh on `DBState.db.utilitySchedules` change, `onRescanRequest`, 30 s tick, dropped stale refreshes (RemindersSettings.svelte:52-86 pattern) |
| 2 Switch locked (`scheduled-runs-switch`, `-locked-note`) | `CheckInput disabled check={state.switchOn}`; no `onChange` writer |
| 3 Off app (`scheduled-runs-off-app`) | `state.ok === false && reason === 'unsupported'`: rows without actions, switch and Limits hidden |
| 4 State unreadable (`scheduled-runs-state-banner`) | `reason === 'unreadable'`; Limits shows defaults, inputs read-only, no Save/Reset |
| 5 Day unreadable (`scheduled-runs-day-banner`) | `state.ok && dayUnreadable`; no action, nothing written |
| 6 List container | not repeated: the reminders' `reminders-list-banner` covers it (RemindersSettings.svelte:220); the section renders no rows |
| 7 Sealed / failed (`scheduled-runs-action-error` or `-sealed-note`) | `reason === 'sealed'` note; command failures through `runCopy.failureText` |
| 8 Empty (`scheduled-runs-empty`) | `entries.length === 0` |
| 9 List (`scheduled-runs-group-<group>`, row `scheduled-run-item`) | group: inert -> `newer`; paused -> `paused`; `armAt === null` -> `needs-confirmation`; else `active`. Next: `dueSlot({trigger, zone, now, floorAt: armAt ?? createdAt, last})` as scheduledRun.ts:668-671; `idle.nextAt` or `due.slotAt`; `clock-changed` none. Last: ledger `entry` (state + time; Open Q5) |
Test ids must not start with `reminders-section-` (RemindersSettings.svelte.test.ts:176 counts that prefix).

### 4. Write orders and failure mapping
createRun (mirror of createRemind, remindCommands.ts:155-215):
1. Fields: trimmed text non-empty, <= 4000 code points (`SCHEDULE_TEXT_MAX_CODE_POINTS`), `isWallTime`; weekly days non-empty, distinct, integers 0-6, stored sorted; once: `isCalendarDate` and `checkLeadTime(remindInstant(...), now)` (remindDue.ts:93, 211) -> `past`/`too-soon`.
2. `runTargetOf` -> `conversation-gone | no-preset | assistant | preset-refused (presetText = resolution.text) | no-model`.
3. List: container -> `list-refused/container`; settings `readRunState([])`: `sealed`, `unreadable -> state-unreadable`, `failed -> store-refused`, `unsupported` -> no arm store, caps = defaults; else caps from state. Count of `run` entries (Open Q6) >= `caps.maxSchedules` -> `max-schedules`.
4. Build raw from the rule's members only: `{v:1, id, action:'run', target:{kind:'utility', conversationId}, trigger:{kind:'wall', time:{h,m}, repeat}, run:{presetId}, text, createdAt: now, updatedAt: now}`. No grant/handle/approval/alias member (MC-13207).
5. `hash = scheduleArmHash(raw, model)`; null -> `arm-failed`.
6. Supported: `writeScheduleArm(id, makeArm(hash, now))`: ok -> armed; `unsupported` -> disarmed and continue; `sealed`/`unreadable`/`failed` -> that refusal, nothing else written. Unsupported page: skip the arm, disarmed.
7. One synchronous step: re-check fields with fresh `now`, list not container, count < maxSchedules, then `createSchedule(raw)`; refusal -> `list-refused` + `listReason` (an arm already written stays as a harmless orphan, as createRemind). `forbidden-member` refusal: `list-refused` with `console.error` (defect of our builder).
8. `requestRescan()`.

editRun (also Confirm; MC-13677 re-arms whatever the prior arm state):
1. Fields as above; `liveViewOf(view)` readable `run` else `absent`/`not-editable`.
2. `runTargetOf(conversationId, newPresetId)` (Open Q3: refreshed to the conversation's current preset; else stored `run.presetId`).
3. Draft = `toPlainJson(live.raw)` with `applyRunEdit` (text, time, repeat, presetId; every other member kept) inside try -> `edit-failed`; hash null -> `arm-failed`.
4. State read: `sealed`/`unreadable` refuse; supported -> `writeScheduleArm` first (refusal: nothing changed, the old arm stays valid for the old definition); unsupported -> disarmed.
5. Synchronous: `liveViewOf(view)` again -> `absent`; `try { updateSchedule(view, applyRunEdit) } catch { console.error; edit-failed }` (2280 G2 F2); refusal -> `list-refused`.
setRunPaused: live view check; `setSchedulePaused` (scheduleStore.ts:177); no arm change (hash ignores `paused`, scheduleArmHash.ts:33).
deleteRun: `deleteSchedule(view)` first, then best-effort `writeScheduleArm(id, null)` (try/catch, log). Ledger entry left (claim-port-owned; runner reads requested ids only).
saveRunCaps: validate all five first: `Number.isInteger(v) && min <= v <= max` from `CAP_RANGES`; any failure -> `{reason:'caps-invalid', fields}` and no state call at all. Then `patchScheduleState(state => ...)`: stored `caps` present and not a plain object -> `patch: null`, result `caps-unreadable` (Open Q4); else `copyRecord(stored caps)` with the five set via `setMember`, `patch: {set:{caps}}`. Refusals map `sealed`, `unreadable -> state-unreadable`, `unsupported`, `failed -> store-refused`.
resetRunCaps: same step; `caps` absent -> `patch: null` (never creates the file); non-object -> `caps-unreadable`; else copy minus the five known names, `set` it (unknown members kept).
Nothing in the module names `runs`, `day`, `ledger`, `remind` or `arms` in a patch.

### 5. Copy keys (`language.scheduledRuns`, draft purpose; final words from the ui-copy pass, docs/workflow/ui-copy.md)
Changed values: `reminders.title`, `settingsShellPageReminders` -> "Reminders and scheduled runs" (en + 7 locales).
New: `remindersHeading` (h3 over reminder content), `sectionTitle`, `switchLabel`, `switchLockedNote`, `offAppNote`, `stateUnreadableBanner`, `dayUnreadableBanner`, `sealedNote`, `empty`, `groupActive`, `groupPaused`, `groupNeedsConfirmation`, `groupNewer`, `needsConfirmationNote`, `newerNote`, `paused`, `nextAt(when)`, `lastDone(when)`, `lastFailed(when)`, `lastSkipped(when)`, `lastMissed(when)`, `lastRunning(when)`, `edit`, `turnOnAgain` (Open Q7), `pause`, `resume`, `delete`, `deleteConfirm`, `schedule` (Utility button), `cardTitle`, `cardEditTitle`, `cardMessage`, `cardTime`, `cardRepeats`, `repeatOnce`, `repeatDaily`, `repeatWeekdays`, `repeatWeekly`, `cardDate`, `cardDays`, `runsWith(preset)`, `limitsInForce(tokens, minutes)`, `cardSave`, `cardCancel`, `saved`, `savedNotArmed`, `limitsTitle`, `capReplyTokens`, `capMinutes`, `capRunsPerDay`, `capTokensPerDay`, `capMaxSchedules`, `capRange(min, max)`, `capInvalid(min, max)`, `capStoredDefault`, `capStoredClamped`, `capsUnreadableNote`, `limitsSave`, `limitsReset`, `limitsSaved`, and one `fail*` per `RunFailureReason` (`failEmptyText`, `failTextTooLong`, `failInvalidTime`, `failInvalidDays`, `failPast`, `failTooSoon`, `failConversationGone`, `failNoPreset`, `failAssistant`, `failPresetRefused`, `failNoModel`, `failMaxSchedules(max)`, `failStateUnreadable`, `failSealed`, `failArmFailed`, `failListRefused`, `failAbsent`, `failNotEditable`, `failStoreRefused`, `failGeneric`). Reused: `reminders.conversationDeleted`, `reminders.untitledConversation`. Day initials and names through `Intl` (`weekday: 'narrow' | 'long'`), as `formatRemindDate` does (remindCopy.ts:79-87); no keys.

## Expected files
See section 1: 1 engine line, 2 TS modules, 6 Svelte (4 new, 2 edited, plus CheckInput), en.ts + 7 locales, 9 test files (8 new, 1 edited). About 27 files.

## Invariants and compatibility
- I1 Nothing writes `runs` (MC-13670); `CheckInput` disabled, no `onChange` writer.
- I2 A run item carries only `v,id,action,target,trigger,run{presetId},text,createdAt,updatedAt` (+`paused` via the list writer); never grant/handle/approval/alias (MC-13207).
- I3 Arm before item for create and edit; an arm failure other than `unsupported` writes nothing; `unsupported` saves the item disarmed.
- I4 The arm hash input equals the runner's (`readItem`, scheduledRun.ts:137-146).
- I5 Caps: refuse, never clamp, on write (MC-13673); unknown `caps` members kept; reads show `capsOf` effective values with notes (MC-13524).
- I6 The state read never writes and never creates the file; `day` never written (MC-13675, MC-350).
- I7 Off app: no create/edit/pause/delete controls, no Limits, no switch; list read-only (MC-13676 reading).
- I8 No format change: state file stays v1, list envelope v1; `.bin`/`.rtb` untouched (MC-175/223/774 unaffected). The caps write and creation write only members MC-13522/13524 already define.
- I9 Theme: no `data-part`; tokens from styles.css; `min-h-11`; `risu-focus-ring`.

## Acceptance scenarios
A1 Create on Tauri: arm then item, row in Active with the week strip. A2 Arm store unsupported: item saved, row in Needs confirmation. A3 Arm refused (sealed/unreadable/failed): no item, error line. A4 maxSchedules reached: refused, nothing written; a run added between arm and item also refuses. A5 Edit/Confirm re-arms (also a disarmed item); `updateSchedule` throw -> `edit-failed`, list unchanged. A6 Pause/Resume keep the arm; Delete removes item and arm. A7 Caps: out of range or non-integer refused per field, nothing written; valid Save keeps unknown members; Reset drops the five and keeps the rest; absent file stays absent on Reset. A8 Day unreadable -> banner, file bytes identical. A9 State unreadable -> banner, Limits read-only. A10 Off app: list read-only, no Schedule button in Utility. A11 Page and nav label read "Reminders and scheduled runs"; the reminder part unchanged. A12 Switch disabled, shows stored value, click writes nothing. A13 Created item runs under the real runner when the switch is seeded on in a test store.

## Required tests
Class key: RR = regression reproducer; CG = compatibility guard (passes before and after); NG = guard over new behaviour (on base it fails only because the module does not exist, which does not qualify as a reproducer; its evidence is the mutant kills); DG = diagnostic. Command tests follow remindCommands.test.ts:1-108 (real list writer, real state writer over `createMemoryByteStore`, `appStore` mocked by kind, `scheduleStore.updateSchedule` wrapped to throw on demand).
| id | file | scenario | class | pre-fix base / expected failure | fixture |
|---|---|---|---|---|---|
| T-C1 | runCommands.test | A1 order: store write log shows the arm key written before `utilitySchedules` grows; result armed | NG | n/a | memory store, kind tauri |
| T-C2 | runCommands.test | I2: created raw's key set equals the listed set exactly, nested `target/trigger/run` exact | NG | n/a | same |
| T-C3 | runCommands.test | A3: `writeScheduleArm` answers `sealed` (clearScheduleArmsForRestore), `unreadable` (bad bytes), `failed` (store.write throws): no item, state bytes identical | NG | n/a | putState bytes |
| T-C4 | runCommands.test | A2: kind `node` -> item saved, `armed:false`, no state file | NG | n/a | kind node |
| T-C5 | runCommands.test | field refusals: empty, 4001 cp, bad time, weekly `[]`/`[1,1]`/`[7]`, past once, too soon; nothing written | NG | n/a | |
| T-C6 | runCommands.test | A4: caps `maxSchedules:2` with 2 run items -> `max-schedules`; 1 run + reminders -> allowed; inert run counts | NG | n/a | seeded list |
| T-C6b | runCommands.test | A4 race: store `write` hook adds a run item while the arm is written -> refused at re-check, no item | NG | n/a | hooked store |
| T-C7 | runCommands.test | preset source: record.preset id stored; bound assistant conversation stores its preset; unbound with `preset:null` -> `no-preset`; unreadable binding -> `assistant` | NG | n/a | conversations via conversationStore |
| T-E1 | runCommands.test | A5: edit of a disarmed item writes a new arm matching the new definition; armed item gets the new hash | NG | n/a | |
| T-E2 | runCommands.test | edit arm refused (`sealed`) -> item unchanged (deep equal), old arm unchanged | NG | n/a | |
| T-E3 | runCommands.test | `updateSchedule` throws -> `edit-failed`, no rejection, list unchanged | NG | n/a | wrapped mock |
| T-P1 | runCommandsParity.test | A13/I4: `createRun` with no pre-arm, state seeded `runs:{on:true}` by the test, runner pass at a slot -> ledger `claimed`/`done`, not `skipped`/unarmed; plus a Hybrid-mode and a bound-assistant conversation | NG (L4) | n/a | scheduledRunHarness.ts setup with `armed:false` |
| T-D1 | runCommands.test | A6: pause keeps arm and hash; delete removes item and arm, ledger entry left | NG | n/a | |
| T-K1 | runCommands.test | A7: out of range (each bound -1/+1), non-integer, NaN -> `caps-invalid` with exactly the bad fields; no `patchScheduleState` write (bytes identical, absent stays absent) | NG | n/a | |
| T-K2 | runCommands.test | valid Save keeps `caps.extra`, `runs`, `day`, `ledger`, `remind`, `arms` and an unknown top-level member byte-equal | NG | n/a | real-shaped state written through `writeScheduleArm` + `patchScheduleState`, as the producers write it (MC-329) |
| T-K3 | runCommands.test | Reset: five removed, `extra` kept; absent file stays absent; non-object caps -> `caps-unreadable`, bytes identical | NG | n/a | |
| T-S1 | runCommands.test | `readRunState` on absent file -> no file created; on present file -> bytes identical | NG | n/a | |
| T-S2 | runCommands.test | `day` malformed -> `dayUnreadable` true, file unchanged; capNotes `default` for `"x"`, `clamped` for 99 runsPerDay and 2.5, null when absent | NG | n/a | |
| T-S3 | runCommands.test | every writer leaves `runs` exactly as stored (`{on:false, flag:'x'}` kept; absent stays absent) | NG | n/a | |
| T-S4 | runCommands.test | `readRunState(items).views` equals `createStateFileClaimPort(...).snapshot(items).views` for armed, wrong hash, opaque and run entries | CG (equal before and after any engine edit) | n/a | |
| T-L1 | runCommands.test | `listRuns` groups, `nextAt` via dueSlot, reminders excluded | NG | n/a | |
| T-Y1 | runCopy.test | every `RunFailureReason` has its own text; formatters use `Intl` | NG | n/a | |
| T-R1 | RemindersSettings.svelte.test | A11: h2 text equals `language.reminders.title` and that value is "Reminders and scheduled runs"; existing rows unchanged | RR, DESIGNED, NOT DEMONSTRATED | base 2c71d8c8e: value assertion fails ("Reminders") | existing harness + section stub |
| T-R2 | CheckInput.disabled.svelte.test | A12: `disabled` -> input `disabled`, click fires no `onChange`; without the prop unchanged | RR (disabled half), CG (default half), DESIGNED, NOT DEMONSTRATED | base: `input.disabled` false (prop ignored) | mount |
| T-U1 | UtilityScreen.schedule.svelte.test | A10: `runsSupported` true + saved -> Schedule button, opens card stub with the id, `aria-pressed`; false -> no button; unsaved -> disabled | RR for "no button on base", DESIGNED, NOT DEMONSTRATED (risk: mocking a module absent on base may fail at resolution, which would not qualify) | base: button query null | remindMe test setup (UtilityScreen.remindMe.svelte.test.ts:1-60), card stubbed |
| T-W1 | ScheduleRunCard.svelte.test | fields sent per repeat kind, weekly toggles `aria-pressed` and at least one day, error text per code, Save calls `createRun`/`editRun`, toast + close, `runsWith` line | NG | n/a | commands mocked |
| T-W2 | ScheduledRunsSection.svelte.test | states 1-9 by scripted `listRuns`; off-app has no buttons; delete asks `alertConfirm`; Confirm opens the card in edit mode; no element writes `runs` | NG | n/a | commands mocked, jsdom |
| T-W3 | ScheduledRunLimits.svelte.test | range hints, `aria-invalid` + `aria-describedby` on refused fields, notes for stored default/clamped, Reset calls `resetRunCaps` | NG | n/a | |
| T-X1 | existing suites | `src/lang/localeParity.test.ts`, settingsParts.test.ts, settingsCriticalClosure.test.ts, the three Settings mock suites, the UtilityScreen.*.svelte.test.ts files (the button is hidden there because the store kind is not tauri) | CG | pass before and after | unchanged |

## Mutants to kill
| id | mutation | killed by |
|---|---|---|
| M1 | createRun writes the item before the arm | T-C1, T-C3 |
| M2 | `unsupported` arm answer refuses creation | T-C4 |
| M3 | `sealed`/`unreadable`/`failed` treated like `unsupported` | T-C3 |
| M4 | maxSchedules check removed, or `>` for `>=` | T-C6 |
| M5 | count excludes inert runs or includes reminders | T-C6 |
| M6 | post-arm re-check of the count removed | T-C6b |
| M7 | builder adds a member (e.g. `zone`, `conversationTitle`) | T-C2 |
| M8 | hash without `model`, or with the screen-selection preset | T-P1 |
| M9 | editRun keeps editRemind's "re-arm only if armed" | T-E1 |
| M10 | editRun writes the item before the arm | T-E2 |
| M11 | try/catch around `updateSchedule` removed | T-E3 |
| M12 | caps Save builds a fresh object (drops `extra`) | T-K2 |
| M13 | caps Save clamps instead of refusing | T-K1 |
| M14 | caps Save accepts non-integers | T-K1 |
| M15 | caps Save writes the valid fields when one is invalid | T-K1 |
| M16 | Reset writes `caps` when absent (creates the file) | T-K3 |
| M17 | non-object `caps` replaced | T-K3 |
| M18 | `readRunState` returns a non-null patch | T-S1 |
| M19 | `dayUnreadable` constant false | T-S2, T-W2 |
| M20 | any writer sets `runs` | T-S3 |
| M21 | deleteRun skips the arm drop | T-D1 |
| M22 | section renders Edit/Delete or Limits when unsupported | T-W2 |
| M23 | Schedule button shown when `runsSupported` is false | T-U1 |
| M24 | CheckInput ignores `disabled` | T-R2 |
| M25 | `readRunState` view ignores the hash (any arm counts) | T-S4 |
Mutants run on scratch copies outside the repository (ownership.md); results go to the impl report.

## 8. Implementation steps (one Sonnet coder each, in order, one writer at a time)
1. Engine export + `runCommands.ts` + T-C*, T-E*, T-P1, T-D1, T-K*, T-S*, T-L1; mutants M1-M21, M25. Gate 2 by opus-reviewer (changed contract: arm/item commit order and state-file writes).
2. `runCopy.ts` + en.ts group and the two renamed values + T-Y1 (ui-copy skill loaded).
3. CheckInput `disabled`, WeekStrip, ScheduleRunCard + T-R2, T-W1; M24.
4. ScheduledRunsSection, ScheduledRunLimits, RemindersSettings edits + its test stub + T-R1, T-W2, T-W3; M22.
5. UtilityScreen button + T-U1; M23.
6. Translator: 7 locales for the new group and the two renamed values (MC-058; preserve maintainer ko edits); localeParity.
7. Targeted runs: `src/ts/process/utility/schedules src/lib/Setting src/lib/Utility src/lib/UI src/lib/SettingsShell src/ts/themePack src/lang`, `pnpm check`. Optional Note 9 visual check of the section at 360 px (Note 9 playground rules) if Gate 2 asks.

## Risks and trade-offs
- R1 Hash drift: the recipe is copied, not shared (sharing needs an engine change). T-P1 is the only drift guard; any later runner change to `readItem` must keep it green.
- R2 Two reads per refresh (`listRuns` state read + `listRemind`), both cheap chain steps; the 30 s tick doubles them. Acceptable on the Note 9; could share one tick later.
- R3 Orphan arm when the item write refuses after the arm write (same as createRemind); harmless, never fires without an item.
- R4 `scheduleState.ts` header (lines 19-21) lists the file's creators; the caps Save creates the file through `patchScheduleState`, which the header names, so no comment edit is needed.
- R5 RemindersSettings' existing h3 section headings sit beside the new h3 "Reminders" (flat outline); changing them to h4 would break RemindersSettings.svelte.test.ts:179. Kept flat.
- R6 The Utility button appears after an async support check (one frame); off-app it never appears.
- R7 Unreadable list entries stay in the reminders section only (they have no action), so the run section never shows them twice.

## Premises
- REOPENED: createRemind order and editRemind's wrap (remindCommands.ts:155-215, 266-274; SIZING UNCERTAIN 1 settled: wrapped). patchScheduleState null patch writes nothing (scheduleState.ts:215-259). capsOf clamps finite and defaults non-finite (scheduleLedger.ts:151-160); CAP_RANGES private (:37). dayOf (:166). snapshot shape and switch reading (scheduleClaimPort.ts:378-397). Runner hash recipe and dueSlot inputs (scheduledRun.ts:125-148, 668-671). Run rule shape (scheduleRunRule.ts:57-75). List writer behaviour incl. throw-through (scheduleStore.ts:134-198). CheckInput has no `disabled` (CheckInput.svelte:3-28). Conversation preset is `record.preset`, updated per send (utilityConversation.svelte.ts:1568-1580, 2456-2460). The three Settings mock files stub RemindersSettings whole. RemindersSettings test counts `reminders-section-` ids (:176). Module graph test does not cover new modules (scheduleModuleGraph.test.ts:32-67).
- SIZING UNCERTAIN 2: 27 test files mention "census"; those that scan Settings Svelte trees key on `data-part`/markers (settingsCriticalClosure.test.ts:15-30, settingsParts) and add nothing for a component without parts. Reasoned, not executed. UNCERTAIN 3 (lint tier) moot: no parts. UNCERTAIN 4 (switch-off abort) moot: MC-13670. UNCERTAIN 5 (DV rows): moved by MC-13670.
- INHERITED FROM SIZING: Settings shell registration (settingsPages.ts:62), icon, en.ts restore texts (:5655-5685), `onScheduleRunEvent` boot ordering (not used here), list limits 96 KiB / 4000 cp.

## Open items
Product questions (recommended option first; the plan uses it):
- Q1 Hybrid-mode saved conversations get the Schedule button too (rec: yes, like Remind me; the runner reads `mode` and runs both, scheduledRun.ts:138). Alternative: Utility mode only.
- Q2 Preset a new run stores: the conversation's `record.preset` (what it last ran with), bound assistant's preset when bound (rec). Alternative: the screen's current picker selection.
- Q3 Edit/Confirm refreshes `run.presetId` to the conversation's current preset (rec, MC-13672 "current preset"). Alternative: keep the stored preset.
- Q4 A stored `caps` that is not an object: Save and Reset refuse and keep it, editor shows defaults with a note (rec, MC-350/MC-13675 posture). Alternative: replace it on an explicit Save.
- Q5 Last outcome row shows state and time only; reason wording ships with L2's outcome rendering (rec). Alternative: map the runner's reason codes now (about 15 codes plus free-text failures).
- Q6 maxSchedules counts every stored `run` entry, readable or inert, paused included (rec). Alternative: readable and unpaused only.
- Q7 Restore notices (R5/E7): keep `clearedNotImported` and the four `.rtb` texts unchanged and label the run's needs-confirmation action "Turn on again", so "turn them on again in Settings" is exact (rec). Alternative: reword the five notices (8 locales each).
Not product:
- The DESIGN's day count line (P1) is dropped: MC-13675 asks only for the banner and the read is available, but no layout row exists for it.
- No CheckInput caller passes `disabled` today (multiline grep of src for `<CheckInput ... disabled`: 0 matches), so the new prop changes no existing screen.

Artifacts: this file only (C:\Users\yor42\AppData\Local\Temp\schedui\PLAN.md). No repository writes, no commands beyond reads.
