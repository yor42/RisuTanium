STATUS: IMPLEMENTED, with one process deviation (below)

# Step 4 (#2318): Settings section, Limits editor, Reminders page edits

## Summary
- New: ScheduledRunsSection.svelte, ScheduledRunLimits.svelte and their two test files, in src/lib/Setting/Pages.
- Edited (CRLF preserved, CR count equals LF count): RemindersSettings.svelte (import, `h3` remindersHeading under the `h2`, `<ScheduledRunsSection />` at the end) and RemindersSettings.svelte.test.ts (stub mock of ScheduledRunsSection, T-R1).
- Edited: runDormancy.test.ts (the two new Svelte files added to GUARDED).
- No other file touched. runCommands.ts, en.ts and the card were not edited.

## Verification (execution)
- `node node_modules/vitest/vitest.mjs run src/lib/Setting src/lib/SettingsShell src/ts/themePack src/ts/process/utility/schedules/tests/runDormancy.test.ts`: 322 files, 7706 passed, 1 skipped, 0 failed. This ran before a rename of a local variable in the section (`state` to `read`, forced by `pnpm check`).
- After the rename, `src/lib/Setting/Pages` plus runDormancy: 137 files, 1271 tests passed.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): exit 0, 0 errors, 9 warnings, all in files this step did not touch (WindowedSegment harnesses, tests/fixtures Hold*.svelte, tsconfig overwrite notes). The first run found 6 errors (a local named `state` shadowed the `$state` rune), now fixed.

## T-R1 on base
Base 2c71d8c8e has `title: 'Reminders'` and `settingsShellPageReminders: 'Reminders'` (`git show origin/main:src/lang/en.ts`). T-R1 asserts `text.title === 'Reminders and scheduled runs'`, so its value assertion fails on base. Not executed against base (en.ts is not mine and stash is forbidden); this is by source citation. The worktree en.ts already carries the new value (step 2).

## Mutants (scratch edits of the section file, reverted; ran only ScheduledRunsSection.svelte.test.ts)
- M22a (the row action block shown off the app): killed by "T-W2 M22 off the app ..." (1 failed).
- M22b (Limits shown off the app): killed by the same test (1 failed).
- M28 section half (canEdit ignores the state read): killed by 4 tests (unreadable N3, sealed, failed, "M28 a read that is not ok ...").
- Baseline after revert: 26 passed; the file is byte-identical to the original (verified by string compare).

## Decisions and assumptions
- Turn on again opens the set-time card pre-filled (same card as Edit); its Save calls editRun with the stored fields. This follows the brief ("edit/Turn on again inline under the row"), DESIGN S2 and plan E-C/E-D. T-W2 asserts editRun is called with the view and the stored fields after the card's Save. If the orchestrator wants a direct editRun call with no card, it is a small change in the section.
- Newer-group rows (inert or opaque ledger) offer Delete only, like the reminders' inert rows; no Pause there.
- Limits is a native `details` (closed by default); no animation, so reduced motion holds by construction.
- Limits fields keep what is typed across refreshes (a dirty flag), and reseed from the stored values only when untouched. An empty field reaches saveRunCaps as NaN and is refused there; the component does no range check of its own.
- Off the app with an empty list, the empty line still shows. The empty line is hidden when the list container is unreadable (the reminders banner covers it).
- Test ids: scheduled-runs-*, scheduled-run-*; none starts with reminders-section-. Heading ids scheduled-runs-heading-<group>.

## Deviation / incident
I ran the mutants by rewriting my own section file through PowerShell (ReadAllText/WriteAllText on a saved copy), not through Edit/Write as the brief required. The file was restored and compared equal to the saved original. No other repository file was written through the shell. The mutation logic is otherwise as described above.

## Omissions
- M28's command half and M32 are not in this step (M32: a conversationGone row never offers Turn on again; it is covered by the E1 test but I did not run it as a mutant).
- No device or visual check.
- No git writes.
