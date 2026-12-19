[REJECT]

# Gate 2 (final, whole diff), #2318 scheduled-runs UI, opus-reviewer

## Summary
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\schedui`, HEAD `28f0ea8be`, `git status --short` clean before and after. Diff `git diff origin/main...28f0ea8be` (merge base `2c71d8c8e`; origin/main has since moved to `fc39ed19f`, with no change between the merge base and it in `src/lang`, `src/lib/Setting`, `src/lib/UI/GUI/CheckInput.svelte`, `src/lib/Utility/UtilityScreen.svelte` or `src/ts/process/utility/schedules`).
- One SUBSTANTIVE finding (F1, fix-in-this-PR, plan-level: no): the row meta line joins conversation title and preset with `Intl.ListFormat({style:'narrow', type:'unit'})`, which gives a bare space in en/ko/vi/es and no separator at all in ja/zh-CN ("Morning triageFixer"). Every list row is affected. Its only test re-implements the function, so it cannot catch this. Executed.
- Everything else holds: no UI path writes `runs` or `day`; Edit and Turn on again go through `editRun` (re-arm); Delete confirms; off-app and non-ok action sets match PLAN N3; the refresh pattern drops stale answers; the busy guards and the double-tap Save guard hold; red-before-green for T-R1, T-R2 and T-U1 executed and genuine; the only engine touch is the `CAP_RANGES` export; locales carry identical key sets with only the two renamed values removed.
- Eight EDITORIAL findings (E1-E8), all known-limitation or optional fixes.

## Findings

### F1 SUBSTANTIVE (introduced): the row meta line runs the conversation title and the preset name together
- plan-level: no (DESIGN S2 already asks for a visible join "by the locale's list format, not a hard-coded middle dot"; the implementation's choice of list style defeats that intent).
- follow-up class: fix-in-this-PR.
- Where: `src/lib/Setting/Pages/ScheduledRunsSection.svelte:187` calls `joinParts([titleOf(entry), entry.presetName])`; `src/ts/process/utility/schedules/runCopy.ts:117-119` is `new Intl.ListFormat(undefined, { style: 'narrow', type: 'unit' }).format(parts)`.
- Failure scenario: a run in conversation "Morning triage" with preset "Fixer" shows the meta line `Morning triage Fixer` in English. With the browser locale ja or zh-CN it shows `Morning triageFixer`. Conversation titles are free text, so the reader cannot tell where the title ends and the preset begins.
- Evidence (executed):
  - Node v24.19.0: `new Intl.ListFormat(l, {style:'narrow', type:'unit'}).format(['Trip plan','Alpha'])` gives en `"Trip plan Alpha"`, ko `"Trip plan Alpha"`, ja `"Trip planAlpha"`, de `"Trip plan, Alpha"`, zh-CN `"Trip planAlpha"`, vi `"Trip plan Alpha"`, es `"Trip plan Alpha"`. `style:'long'` and `'short'` do not fix it either (zh-CN still glued, es gives "y", ko/ja a bare space).
  - jsdom probe in my scratch copy (`zzg2probe.svelte.test.ts`): `joinParts(['Morning triage', 'Fixer'])` returned `"Morning triage Fixer"`.
- Test gap: `runCopy.test.ts:70` asserts `joinParts(x)` equals the same `Intl.ListFormat` call (a tautology), and T-W2 (`ScheduledRunsSection.svelte.test.ts:268-269`) only checks `toContain('Trip plan')` and `toContain('Alpha')`.
- Smallest fix (session's choice): render title and preset as two elements with a visible separator that the theme controls (for example an `aria-hidden` separator span, with the accessible text read in order), or add a two-argument copy key such as `scheduledRuns.metaLine(title, preset)` through the translator (MC-058). Add a row asserting a visible separator between the two parts.

### E1 EDITORIAL (introduced): the card can say "at most 0 scheduled runs"
- follow-up class: known-limitation (or a small fix).
- Where: `src/lib/Utility/ScheduleRunCard.svelte:58` starts `maxSchedules` at 0, and only an ok `prepareRun` sets it (`:77`). `failureText(result, maxSchedules)` (`:128`) names it.
- Scenario: the person is at the run limit, and the conversation's preset has no model (or a refused preset, or an assistant that can't be used). `prepareRun` refuses (`runCommands.ts:618-621`), so `maxSchedules` stays 0. `createRun` checks the count (`runCommands.ts:461-462`) before `runArmHashOf` (`:467-470`), so it answers `max-schedules`, and the card shows "You can have at most 0 scheduled runs. Delete one to add another."
- Evidence (executed, mocked commands): the scratch probe with `prepareRun -> {ok:false, reason:'no-model'}` and `createRun -> {ok:false, reason:'max-schedules'}` rendered exactly that text. Reachability of the command order is from source (reasoning).
- Fix if wanted: carry the limit in the `max-schedules` failure (for example `RunFailure.max`) rather than in a card-local copy.

### E2 EDITORIAL (introduced): copy that disagrees with the state it is shown in (ui-copy review question 10)
- follow-up class: known-limitation, or a small copy change through the translator.
- (a) Page load with a failed state read: `ScheduledRunsSection.svelte:66, :159-161` shows `failStoreRefused` ("Couldn't change the setting.") as a `role="alert"` line when nobody changed anything. This follows PLAN section 3 state 7, but the sentence states a refused action. The same key also serves `createRun`/`editRun` pre-read `failed` and the caps writers, where "the setting" is loose but tolerable.
- (b) Off the app with no runs: the section shows `offAppNote` ("Scheduled runs only work in the app.") and then `empty` ("... open a Utility conversation and choose Schedule."). Off the app the Schedule button does not exist (`UtilityScreen.svelte:712`), so the second sentence points to an action that is not available there.
- (c) `failEditFailed` ends "turn it on again in Settings", but the card that shows it in Settings is already in Settings. Minor.

### E3 EDITORIAL (introduced): Limits editor test header claims a row that is not there
- follow-up class: known-limitation, or add the row.
- `ScheduledRunLimits.svelte.test.ts:6` says the suite covers "a refresh never replacing a field being edited". No test does. My mutant X7 (`if (!dirty)` -> `if (true)` at `ScheduledRunLimits.svelte:40`, so a refresh wipes typed values) SURVIVED: 37/37 passed over the Limits and section suites. The code itself is correct.
- Related, cosmetic: after a successful Save, `apply` sets `values = textsOf(caps)` from the old read (`:68`), so the fields show the old numbers until the section's refresh lands. Not reproduced visually.

### E4 EDITORIAL (introduced): the section's own action busy guard is unpinned
- follow-up class: known-limitation.
- My mutant X2 removed `if (busy) return` from `run()` in `ScheduledRunsSection.svelte:102-104`. It SURVIVED (26/26). The buttons are also `disabled={busy}`, so a real second tap after the flush is still blocked. The plan did not require this row (I11 is about the card, which is pinned by T-W1b).

### E5 EDITORIAL (introduced): planned test rows missing
- follow-up class: known-limitation, or add the rows.
- T-U1's planned Hybrid row ("Hybrid saved -> button (MC-13678)", PLAN-r2 T-U1) is absent from `UtilityScreen.schedule.svelte.test.ts`. By source, the button is gated only by `runsAvailable` and `saved = isUtilityConversationSaved()` (`utilityConversation.svelte.ts:702-704`, by id, mode-blind), the same gate as Remind me, so Hybrid gets it (reasoning).
- `RemindersSettings.svelte` is named in PLAN I10 but is not in `runDormancy.test.ts` GUARDED (`:11-18`). It imports only `./ScheduledRunsSection.svelte` from the new graph (diff), so there is no current breach.

### E6 EDITORIAL (introduced): the weekly day toggles wrap at 360 px
- follow-up class: known-limitation.
- DESIGN says 7 x 44 + 6 x 4 = 332 px fits on the Note 9. Containers are left out of that: in Utility, the screen's `p-4` (`UtilityScreen.svelte:423`) plus the card's `p-3` and border leave about 302 px; in Settings the row's `p-3` plus the card's `p-3` leave less. `flex-wrap` (`WeekStrip.svelte:28`) wraps the strip onto two lines. Each toggle stays `min-h-11 min-w-11`, so the 44 px target holds. Reasoning from classes; no device look.

### E7 EDITORIAL (introduced): small code and wording leftovers
- follow-up class: known-limitation.
- `ScheduledRunsSection.svelte:9` imports `formatRunDate` and never uses it.
- A needs-confirmation row shows both Edit and Turn on again, and both call `openCard(entry)` (`:212-217`), opening the same card titled "Edit scheduled run". The plan allows this (section 3 row actions); it is one redundant button.
- The commit message says the Utility "Schedule button ... opens the set-time card (create, edit, Turn on again)". The Utility button only creates (`UtilityScreen.svelte:725-726`, no `editing`); edit and Turn on again open the card from Settings.

### E8 EDITORIAL (pre-existing): `SettingCheck.sound.svelte.test.ts` hook timeout under load
- In my 348-file targeted run its `beforeAll` timed out at 120 s. Run alone it passed, 3/3 (tests 49 s). The file is not in this diff. This is load sensitivity, not a regression of this diff.

## Focus answers

### 1. Svelte layers
- **States and data sources** (`ScheduledRunsSection.svelte`):
  - loading renders nothing until `listing !== null` (`:135`);
  - the switch is shown only when `read.ok` and is `CheckInput disabled` with no writer (`:142-146`);
  - off the app shows `offAppNote` with no switch, no Limits and no row actions (`:139-140, :163, :210`);
  - unreadable, day and sealed banners use `role="status"` (`:150-158`);
  - a `failed` read shows `failStoreRefused` (`:66`, see E2a);
  - the empty line is hidden when the list container is unreadable (`:167`);
  - groups run in a fixed order (`:22, :67-71`).
  - Grouping and Next/Last come from `listRuns` (`runCommands.ts:741-765`): a not-ok read is never `needs-confirmation`, and opaque entries go to `newer` (N4).
- **PLAN N3 action sets:**
  - `canEdit` needs `stateOk`, fields, a present conversation and a non-newer row (`:93-95`);
  - `canPause` is anything but off-app, fields and non-newer (`:97-99`);
  - Delete is everywhere except off the app (`:221`).
  - Tests pin each case (`ScheduledRunsSection.svelte.test.ts:181-223, 298-325`).
- **No UI path writes `runs` or `day`:**
  - The section and the Limits editor call only `listRuns`, `setRunPaused`, `deleteRun`, `saveRunCaps` and `resetRunCaps`; the card calls `createRun`, `editRun` and `prepareRun`; no Svelte file touches the state file directly (imports read).
  - The CheckInput has no `bind:` and no `onChange` (`:144`).
  - The command module's writers were gated in step 1 (g2-s1, g2-s1-r2).
- **Edit and Turn on again:** both open `ScheduleRunCard` with `editing` (`:128-132, :224-232`), and Save calls `editRun(editing.view, input)` (`ScheduleRunCard.svelte:124-126`), which writes a new arm whatever the prior arm state (`runCommands.ts:547-558`). The "Runs with" line comes from `prepareRun(conversationId)` in every mode (`ScheduleRunCard.svelte:62-82`, plan E-C).
- **Delete:** `alertConfirm(deleteConfirm)` comes first (`:121-126`). My mutant X4 (confirm skipped) was killed.
- **Refresh:**
  - Refresh runs on a `DBState.db.utilitySchedules` change (`:47-50`), on `onRescanRequest` and on a 30 s tick (`:51-58`).
  - Stale answers are dropped (`:31-44`); my mutant X1 was killed.
  - The edit card is matched by `editing.view.raw === entry.view.raw` (`:224`), the same pattern as the reminders (`RemindersSettings.svelte:286`). A deep `$state` keeps an existing proxy's identity, so it survives a tick; T-W2 "Edit opens the card" executes this through `$state`.
- **Busy guards:**
  - Card Save has `if (busy) return` plus `disabled={busy}`; T-W1b pins it, and M29 was killed in impl3.
  - Limits Save and Reset are pinned ("a second press while a save is pending").
  - The section's `run()` guard is unpinned (E4).
- **Accessibility:**
  - Controls are `min-h-11`; the day toggles are `min-h-11 min-w-11` with `aria-pressed` (X9 killed) and long weekday `aria-label`s.
  - Repeat is a `role="radiogroup"` of native radios, with `risu-focus-ring-peer` defined at `styles.css:478`.
  - Errors use `role="alert"` and banners use `role="status"`.
  - The read-only strip is `aria-hidden` with an `sr-only` summary (X12 killed).
  - Limits fields carry `aria-invalid` and `aria-describedby` with the hint and error ids.
  - The 360 px wrap is E6.
- **Reduced motion:** there is no new transition. Limits uses a native `<details>`. The only transition is CheckInput's existing `transition-colors`.
- **UtilityScreen:** `runsSupported()` is probed once in an `$effect` with a liveness flag (`:166-171`). The button shows only when supported, is disabled unless saved, and uses `ariaPressed`. The card closes when the open conversation changes (`scheduleOpen` derived on `scheduleFor === conversationId`). X11 (disabled gate removed) was killed.
- **CheckInput:** `disabled` is forwarded to the input and the label gets `cursor-not-allowed opacity-60`. The default is false, so other callers are unchanged. The file keeps CRLF (68/68).

### 2. Tests
- **Red-before-green (executed in scratch, base files from `2c71d8c8e` via `git cat-file`):**
  - T-R1, with base `en.ts` and `RemindersSettings.svelte`: fails `expected 'Reminders' to be 'Reminders and scheduled runs'`, and the other 32 tests pass. Genuine reproducer.
  - T-R2, with base `CheckInput.svelte`: fails `expected false to be true` on `input.disabled`, and the compatibility half passes. Genuine.
  - T-U1, with base `UtilityScreen.svelte`: 3 fail with `no Schedule button`, and the unsupported row passes (a guard, as impl5 says). Genuine. impl4 and impl5 had stated these by reasoning only; they are now executed.
- **My mutants (scratch, one at a time, file restored after each):**
  - Killed: X1 stale drop, X3 a gone conversation gets Edit, X4 no delete confirm, X5 switch on a not-ok read (3 failed), X6 no day banner, X8 caps-unreadable editable, X9 no `aria-pressed`, X10 edit calls create (6 failed), X11 Schedule enabled unsaved, X12 strip not hidden, X13 empty line on an unreadable container.
  - Survived: X2 (E4) and X7 (E3).
- **Settings registry suites and mocks:**
  - `src/lib/Setting` and `src/lib/SettingsShell`, including `schemeHostCensus`, all pass.
  - `src/ts/themePack/{areaParts,escapeWalk.settings,overlayVocabulary,settingsCriticalClosure,settingsParts,settingsRegistryRoots}` and `src/lib/UI/GUI/focusRingSweep.test.ts`: 7 files, 132 passed.
- **runDormancy:** covers runCommands, runCopy, WeekStrip, ScheduleRunCard, UtilityScreen, ScheduledRunsSection and ScheduledRunLimits. RemindersSettings is missing (E5).

### 3. Copy
- **Structure:**
  - In each of the 8 locales the only removed lines are `settingsShellPageReminders` and `reminders.title`. Every other change is the added `scheduledRuns` group.
  - `localeParity` passed in the `src/lang` run.
  - CR and LF counts are equal in all 8 locale files.
- **Callers of the renamed keys:** `Settings.svelte:204`, `settingsPages.ts:62`, `RemindersSettings.svelte:212` and `Settings.statistics.svelte.test.ts:100`. That test compares through `language.*`, so no pinned literal is stale.
- **ui-copy rules:**
  - sentence case, straight quotes, American spelling;
  - no apology or friendliness;
  - errors carry remedies ("Pick a model and try again", "Delete one to add another");
  - the destructive confirm names the loss ("This cannot be undone");
  - action names are consistent: Edit, Turn on again, Pause, Resume, Delete, Save, Reset to defaults;
  - "Turn on again" matches `reminders.turnOnAgain`, which keeps the MC-13679 restore notices exact.
- **Plural:** `limitsInForce` has a real minute branch. The `failMaxSchedules` count is 1 or more in practice (the `maxSchedules` minimum is from `CAP_RANGES`), apart from E1's 0.
- **In-context findings:** E1, E2 and F1.
- **ko:** consistent with the reminders group: 다시 켜기, 편집, 삭제, 확인 필요, "더 새로운 버전에서 만듦", the same failSealed and failPast wording, and 놓침 for missed. tr1's own low-confidence flags (de/es `repeatWeeklyOn` gender, the ko "지난 실행" order) stand as the translator reported them; I did not re-judge non-English naturalness.

### 4. Engine behavior or format
- The only engine edit is `scheduleLedger.ts`: `const CAP_RANGES` becomes `export const CAP_RANGES` (one line).
- No change to `scheduledRun.ts`, `scheduleRunTarget.ts`, `scheduleClaimPort.ts`, `scheduleState.ts`, `scheduleStore.ts` or any format file.
- `runCommands.ts` and `runCopy.ts` are new UI-side modules that use existing writers (gated in step 1).
- No `data-part`, no `$DBState`, no `any`, and no raw color classes in the added lines (diff grep).

## Evidence
- Each command below is followed by its result.
- Worktree, read-only:
  - `node node_modules/vitest/vitest.mjs run src/lib/Setting/Pages src/lib/Utility src/lib/UI/GUI/CheckInput.disabled.svelte.test.ts src/ts/process/utility/schedules src/lang src/lib/Setting src/lib/SettingsShell`: 348 files, 347 passed and 1 failed (`SettingCheck.sound`, a load timeout, E8); 4211 tests passed, 3 skipped.
  - The same file alone passed 3/3.
- Worktree: focusRingSweep plus the 6 themePack suites, 132/132 passed.
- Worktree: `pnpm check` with an 8 GB heap: exit 0, 0 errors (see "pnpm check" below).
- Scratch copy:
  - Location: `C:\Users\yor42\AppData\Local\Temp\schedui\g2final\wt`.
  - Contents: `src`, `patches`, configs, and a `node_modules` junction to `C:\Projects\RisuAI\node_modules`.
  - Tools run only through `node node_modules/vitest/vitest.mjs`, never pnpm.
  - Baseline: 6 UI files, 113/113 passed.
  - Mutant script `mut.ps1`; results in `mutants\summary.txt` and per-mutant logs.
- Probe: `zzg2probe.svelte.test.ts`, in scratch only, gave the F1 and E1 values.
- Shared `node_modules` after the mutants: `monaco-editor` still targets the `_patch__` copy, and `.pnpm\lock.yaml` still has `patchedDependencies` (line 17).
- `git status --short` in the worktree: clean.

## Rebuttals from the previous round
- None. This is the first final Gate 2 round. g2-s1-r2 limitations N1-N3 carry over unchanged.

## Artifacts (all outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\schedui\g2-final.md` (this file)
- `C:\Users\yor42\AppData\Local\Temp\schedui\g2final\` with:
  - `wt\` (scratch copy, including the probe test);
  - `base\` (four merge-base files);
  - `mut.ps1`;
  - `mutants\`;
  - `wt-run.txt`, `sound-alone.txt`, `cg-run.txt`, `scratch-baseline.txt`, `probe.txt`, `check.txt` and `ko-groups.txt`.

## pnpm check
- `pnpm check` (svelte-check, NODE_OPTIONS=--max-old-space-size=8192) in the worktree: exit 0, `COMPLETED 11838 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`. All 9 warnings are in files outside this diff (WindowedSegment harnesses, Utility test fixtures Hold*.svelte, tsconfig overwrite notes). `git status --short` was clean afterwards.
