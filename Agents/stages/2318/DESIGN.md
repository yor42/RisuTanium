# #2318 design note: scheduled runs UI (switch, caps editor, set-time card, Settings list)

Session: schedui, worktree `.claude/worktrees/schedui`, base origin/main `2c71d8c8e`. Inputs: `SIZING.md` (this folder), `Agents/stages/2301/STAGE_HANDOFF.md`, `Agents/stages/2302/STAGE_HANDOFF.md` (leftovers L1 to L7), rulings MC-13520 to MC-13524, MC-13590, MC-13591 and this ticket's MC-13670 to MC-13677 (`Agents/mc/schedui.md`). The visual direction comes from the frontend-design skill. Project theme tokens and the existing Reminders and Utility look win wherever they disagree with it.

## Subject, audience, job

- **Subject.** A personal, phone-first assistant that sends a message to one of your Utility conversations at a time you set, and writes the reply while you are away.
- **Audience.** One heavy user on a Galaxy Note 9 (the floor), who already uses Reminders on the same page.
- **Primary job.** Let them see, at a glance, what runs, when, and whether it ran. Creating and confirming a run is the second job. Limits come third.

## Direction

The surfaces sit inside an existing utilitarian Settings page: bordered `rounded-md` rows, `text-textcolor2` meta lines, outlined `min-h-11` buttons, and `draculared` banners. A new aesthetic would break that page, so the boldness goes into one place, the schedule line, and everything else matches the Reminders section exactly.

**The memorable element: the week strip.** A run's repeat is shown as a row of seven day initials (localized, starting from Sunday = 0, MC-13523), with the scheduled days filled (`bg-selected text-textcolor`) and the others outlined (`border-darkborderc text-textcolor2`). It is information, not decoration: daily fills all seven, weekdays fills Monday to Friday, and weekly fills the chosen days. A once run shows its date instead of the strip. The strip appears on each list row (read-only, `aria-hidden`, with the full repeat sentence as the row's accessible text) and in the set-time card, where it is the weekly day picker (toggle buttons, `aria-pressed`, at least 44 px wide on the Note 9's 360 px viewport: 7 x 44 + 6 x 4 = 332 px fits).

**Time** is the row's lead, set larger (`text-xl font-semibold tabular-nums`), with the message text below it. That is the one typographic change from the reminder row, which leads with its text: a run is about when it fires.

### Tokens (no new colors)

| Role | Token |
|---|---|
| Text, lead time | `text-textcolor` |
| Meta lines, off days | `text-textcolor2` |
| Row and card border | `border-darkborderc` |
| Filled day, selected repeat segment | `bg-selected` |
| Banner border, error text | `draculared` |
| Card surface | `bg-darkbg` |
| Focus | `risu-focus-ring` |

Type: the app's own family and scale. No new typeface, no all-caps labels, no monospace meta.

## Screens and states

### S1. Settings: "Reminders and scheduled runs" page (MC-13671)

The page title and navigation label are renamed. The existing reminder content stays exactly as it is, under a new `h3` "Reminders" section heading. Below it is a new `section` "Scheduled runs".

```
Reminders and scheduled runs                 (h2, renamed)
  Reminders                                  (h3, new heading over the unchanged content)
  ...existing reminder content...
  Scheduled runs                             (h3)
  [ ] Scheduled runs            (switch, disabled)
      Not available yet. Scheduled runs can be set up, but they won't run until a later update.
  [banner: state file unreadable | day counter unreadable | list container]
  [action error line]
  Limits                                      (collapsed disclosure, S3)
  list rows (S2) or the empty line
```

States, each with a `data-testid`:

1. **Loading.** Nothing is rendered until the first refresh answers, the same `listing === null` pattern the reminders use.
2. **Switch locked (MC-13670).** `CheckInput` is disabled and reads the stored `runs.on` (expected off). A note below it says runs don't fire yet. Nothing writes `runs`.
3. **Off the app (MC-13676, confirmed by the maintainer).** On Node or a web page, the snapshot answers `unsupported`. The section shows the list read-only, with the line "Scheduled runs only work in the app." The switch and caps are hidden, and the rows have no edit or delete buttons.
4. **State file unreadable.** A `draculared` banner says the scheduled-runs settings on this device can't be read and nothing will run until they can. Caps show the defaults with a note, and the editor is read-only (a write would refuse with `unreadable`).
5. **Day counter unreadable (MC-13675).** A banner says runs are paused because today's run count can't be read. There is no action. This needs a read of the state file's `day`. See open item P1.
6. **List container unreadable.** The existing `listUnreadableBanner` already covers the shared list. Reuse it; don't add a second banner.
7. **Sealed or failed.** The action error line uses the reminders' failure wording pattern with run-specific text.
8. **Empty.** "No scheduled runs. To add one, open a Utility conversation and choose Schedule."
9. **List.** Rows grouped like the reminders: active, paused, needs confirmation (disarmed: hash mismatch, absent arm, or restore-cleared), then unreadable or newer-version rows (shown with their raw status note and a Delete action only, like the reminders' inert rows).

### S2. List row

```
+--------------------------------------------------+
| 07:30                                  Paused    |
| Summarise my inbox and draft replies             |
| Morning triage  ·  preset name                   |   <- conversation title, then preset
| [S][M][T][W][T][F][S]   or   Mar 3, 2027         |
| Next: tomorrow 07:30  |  Last: done today 07:31  |
| [Edit] [Pause/Resume] [Delete]                   |
+--------------------------------------------------+
```

(The meta line is joined by the locale's list format, not a hard-coded middle dot.)

- The last outcome comes from the ledger entry (`done | failed | skipped | missed | claimed` plus its reason). It is shown as plain text, never as a toast. Outcome events (`onScheduleRunEvent`) are not rendered in this ticket: with the switch locked nothing fires, and durable report-once is L2 (MC-13670).
- Needs confirmation: a note plus a "Confirm" button that opens S4 pre-filled. Saving re-arms (MC-13677).
- Edit opens S4 inline below the row, like `ReminderEditor` in the reminders section.
- Pause and Resume use `setSchedulePaused`. Delete asks through `alertConfirm`.

### S3. Limits (caps editor, MC-13673)

This is a disclosure ("Limits") under the switch, collapsed by default, holding five labelled number inputs. Each label shows its allowed range in the hint line, for example "Runs per day: 1 to 50". The fields are:

- reply length (tokens), from `replyTokens`
- time per run (minutes), from `minutes`
- runs per day, from `runsPerDay`
- tokens per day, from `tokensPerDay`
- scheduled runs at most, from `maxSchedules`

The actions are Save and Reset to defaults. Out-of-range or non-integer input is refused on Save with an inline message on that field (`aria-invalid`, `aria-describedby`), and nothing is written. When the stored value is malformed, the field shows the default with the note "Saved value was not valid; showing the default." Writing goes through `patchScheduleState` and keeps unknown `caps` members. The ranges come from the engine table (see P2).

### S4. Set-time card (create, edit, confirm; MC-13672, MC-13677)

This is opened from the Utility screen's Schedule button (beside Remind me, saved Utility conversations only, hidden off the app) and from Edit or Confirm in Settings. It sits on `bg-darkbg`, inside a `rounded-md border border-darkborderc` card.

```
Schedule a run
Message     [ textarea, 4000 code point limit, counter near the limit ]
Time        [ 07 : 30 ]  (native time input)
Repeats     ( Once | Every day | Weekdays | Weekly )   segmented, aria radio group
            Once   -> [ date ]
            Weekly -> [S][M][T][W][T][F][S] toggles, at least one
Runs with   Preset "X" (the conversation's preset, read-only, MC-13672)
            Limits in force: 1 run up to N tokens, M minutes  (from caps)
[error line]
[Save and schedule]  [Cancel]
```

- Saving writes the arm first, then the item (the `createRemind` order). Edit uses `updateSchedule`, wrapped in try/catch (2280 G2 F2), then re-arms.
- Refusals map to text: list limit, text limit, `maxSchedules` reached (L6), assistant-bound conversation (`schedulePresetId` refuses), no model for the preset, `unsupported` (arm not written: the item is saved disarmed and shown as needs confirmation), unreadable, sealed. A `forbidden-member` refusal is a defect in our own item builder (MC-13207): it shows the generic failure and logs.
- A past once date and time is refused, like the reminders.

## Copy

All strings go into a new `language.scheduledRuns` group in `en.ts`, written to `docs/workflow/ui-copy.md` and the `ui-copy` skill, with all 7 locales from the translator (MC-058), passing `localeParity`. The renamed title changes the existing `reminders.title` and the `settingsShellPageReminders` values. The keys stay; the maintainer's other ko edits are preserved. The wording sketched above is draft only; the ui-copy pass writes the final strings.

## Theme parts

The Reminders page has no `data-part` markers today. This ticket adds none, so `SETTINGS_PART_NAMES` and the lint registry are untouched. If Gate 1 wants parts on the new section, they go in `areaParts.ts` and the settings lint registry together, and `settingsParts.test.ts` must pass. The Utility Schedule button follows its neighbour Remind me, which carries no part.

## Accessibility and motion

- Every control is at least 44 px tall (`min-h-11`).
- The day toggles use `aria-pressed`. The repeat control is a radio group.
- Errors use `role="alert"`, banners use `role="status"`, and focus is visible.
- The only motion is the disclosure opening, and it respects `prefers-reduced-motion`.

## Open items for the plan (not product questions)

- **P1.** Showing the day counter, and its unreadable state, needs a read of `day`. Prefer a read-only helper in the UI command module that uses the exported pure `dayOf` over `readScheduleState` or the claim port `snapshot`. If that needs a port change, drop the row count from the display and keep only the banner. In either case, the state file is never written.
- **P2.** `CAP_RANGES` is private in `scheduleLedger.ts`. Exporting it is a one-line visibility change to a pure table, which the plan records as the only engine touch, rather than duplicating the table.
- **P3.** Off-app detection: use the snapshot's `unsupported` answer, not a platform sniff.
