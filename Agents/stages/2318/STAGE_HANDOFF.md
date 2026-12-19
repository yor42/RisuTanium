# #2318 scheduled-runs UI: stage handoff

Ticket #2318 (refs #2194, #2150), branch `claude/schedui`, one PR. Rulings MC-13670..13679 are in `Agents/mc/schedui.md`.

## Completed

- `28f0ea8be`: the scheduled-runs screens.
- `0a2c91ed2`: the final Gate 2 fixes.
- `710363528`: a merge of origin/main, with no conflicts.
- The PR is opened by this session and merged by lane A.

## Architectural decisions

- UI only. The one engine change is `export` on `CAP_RANGES` in `scheduleLedger.ts`. No change to the runner, claim port, state file format or record shape: schedule records carry no grants, handles or approvals (MC-13207).
- `runCommands.ts` is the UI command layer over the existing writers.
  - Create and edit write the arm before the item, mirroring createRemind.
  - The listing hash follows the runner's readItem recipe, with the preset from `schedulePresetId(saved.record, raw.run.presetId)`. `runCommandsParity.test.ts` pins it.
  - `runDormancy.test.ts` keeps the runner out of the UI import graph.
- The switch is shown but locked (MC-13670). Enabling it, durable run reports, DV-1..DV-6 and L3 belong to a separate engine ticket.
- The page is renamed "Reminders and scheduled runs" (MC-13671).
- The Schedule button is on the Utility screen and uses the conversation's preset, with no picker. Hybrid conversations get it too (MC-13672, MC-13678).
- The Limits editor shows all five caps, refuses values out of range and has Reset to defaults (MC-13673).
- The unreadable day counter shows a banner only (MC-13675).
- Off the app the list is read-only (MC-13676).
- Edit and Turn on again go through the set-time card and re-arm (MC-13677).
- Restore notices are unchanged, with the action labelled "Turn on again". The last outcome shows its state and time only (MC-13679).
- Each run row shows the conversation title, then "Runs with <preset>" on its own line. A list-format join glued them together in ja and zh-CN (Gate 2 F1).

## Changed files

- Engine: `src/ts/process/utility/schedules/scheduleLedger.ts` (the export only).
- New modules: `src/ts/process/utility/schedules/runCommands.ts` and `runCopy.ts`, with tests `runCommands.test.ts`, `runCommandsFixture.ts`, `runCommandsParity.test.ts`, `runCopy.test.ts` and `runDormancy.test.ts`.
- `src/lib/UI/GUI/CheckInput.svelte`: a `disabled` prop, with a test.
- `src/lib/Utility/`:
  - new `WeekStrip.svelte`;
  - new `ScheduleRunCard.svelte`, with a test;
  - `UtilityScreen.svelte`, with the test `tests/UtilityScreen.schedule.svelte.test.ts`.
- `src/lib/Setting/Pages/`: new `ScheduledRunsSection.svelte` and `ScheduledRunLimits.svelte`, each with a test; `RemindersSettings.svelte` and its test.
- `src/lang/`: en.ts plus the 7 locales gain the `scheduledRuns` group and two renamed values. localeParity passes.
- `Agents/mc/schedui.md`, and this stage folder.

## Gates and tests

- Gate 1 is Tier 2: plan r1 and r2, with reviews g1-r1, g1-r2 and g1-r3. The binding amendments are in `PLAN-r2.md`.
- Gate 2:
  - `g2-s1.md` and `g2-s1-r2.md` (step 1, EDITORIAL);
  - `g2-final.md` ([REJECT] on F1, the row join);
  - `g2-final-r2.md` ([APPROVE] after `0a2c91ed2`, every new test killed by its mutant in scratch).
- Verification on `0a2c91ed2`:
  - targeted vitest: 447 files, 9874 passed, 1 skipped;
  - `pnpm check`: 0 errors (9 warnings, none in this diff).
- On `28f0ea8be`: the full vitest run passed (570 files, 11433 passed).

## Device evidence

- APK: debug, built from `0a2c91ed2`, SHA-256 `B7975495FED42EF2F0D0C6697A9B13FCE165BD54AF7B31FDED0D8238AA087F28`. The build worktree's only status lines were line-ending rewrites by the Tauri build (no content diff with `--ignore-cr-at-eol`).
- Note 9 phone 2 (`2ac80128013f7ece`), synthetic data: lease `schedui-phone3`, rows R0 to R7 all ran (`device-run.md`; screenshots in `%TEMP%\schedui\dev3`). Wi-Fi was off at the start and at the end, the reverse list was empty, and the end census equalled the start (released clean). Observations:
  - the switch is locked and does not change on a tap;
  - Limits refuses 9999 with "Enter a whole number from 1 to 50."; Reset to defaults restores all five values;
  - Schedule is enabled only after a send;
  - the card refuses an empty day set and saves a Mon+Thu weekly run;
  - the row shows the title and "Runs with Synthetic Preset" on separate lines, with the week strip and the Next line;
  - Edit re-saves with the new time; Pause and Resume move the run between the groups;
  - Delete asks first and returns the empty state;
  - the Korean page and Limits show no clipping;
  - in the nested Edit card the weekly toggles wrap to a second line (E6).
- Two earlier attempts ran no row: phone 2's signer mismatch and the reset-helper stop (incident 4), then a screen that was off because the brief had no wake key.
- Run incidents: `incidents.md` items 3 and 4.

## Unresolved items and leftovers

- New ticket: the L2 engine work (durable run reports, enabling the switch, DV-1..DV-6, L3), MC-13670.
- New ticket: L7 (Run now and "Done by you"), MC-13674.
- New ticket: a Node state file, toward Node's own always-on agents, MC-13676.
- Known limitations:
  - E4 delete order;
  - E5 second live check;
  - N2 scanner forms;
  - N3 LF in the working tree.
- Known limitations from the final Gate 2:
  - E2a: a failed state read shows "Couldn't change the setting." (follows the plan);
  - E2c: wording in `failEditFailed`;
  - E6: the weekly day toggles wrap to two lines at 360 px (the targets stay 44 px);
  - E8: the pre-existing `SettingCheck.sound` load timeout;
  - the r2 editorials (the second max-schedules site is not pinned on its own; a test title's wording).
- Tooling, for lane A:
  - after an MC-3874 uninstall, the device reset helper's census check does not expect the reinstalled app (incident 4);
  - a lost lease token is recoverable only by letting the lease lapse (incident 3).

## Next stage

None inside #2318. The engine ticket that enables the switch starts from `runCommands.ts` (the `readRunState` and arm helpers) and `MC-13670`.
