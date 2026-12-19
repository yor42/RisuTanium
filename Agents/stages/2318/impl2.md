STATUS: DONE (localeParity fails until the translator step)

## Files
- src/ts/process/utility/schedules/runCopy.ts (new): failureText (one text per RunFailureReason, 23 codes, preset-refused shows the preset's own text, max-schedules takes the limit as 2nd arg), capLabel/capRangeText/capInvalidText, groupTitle, formatRunTime/Date/When, weekdayLabel (narrow/short/long, Intl), repeatSummary (Intl.ListFormat), joinParts (Intl.ListFormat, no middle dot), nextLine, lastLine (state and time only). Type imports only from runCommands, scheduleLedger and scheduleDue (runner stays unloaded).
- src/ts/process/utility/schedules/tests/runCopy.test.ts (new): 33 tests.
- src/lang/en.ts (CRLF kept, CR=LF=7794, no BOM): `scheduledRuns` group after `reminders`; `reminders.title` and `settingsShellPageReminders` = "Reminders and scheduled runs". The first insertion was by shell (incident, accepted by the coordinator).

## New keys (language.scheduledRuns), text in block form in %TEMP%\schedui\step2\block.txt
remindersHeading 'Reminders'; sectionTitle 'Scheduled runs'; switchLabel 'Scheduled runs'; switchLockedNote; offAppNote 'Scheduled runs only work in the app.'; stateUnreadableBanner; dayUnreadableBanner; sealedNote; empty; groupActive 'Active'; groupPaused 'Paused'; groupNeedsConfirmation 'Needs confirmation'; groupNewer; needsConfirmationNote 'Turn it on again to run it.'; newerNote; paused; nextAt(when) 'Next: ..'; lastDone/lastFailed/lastSkipped/lastMissed/lastRunning(when) 'Last: done ..' etc; edit; turnOnAgain 'Turn on again'; pause; resume; delete; deleteConfirm; schedule 'Schedule'; cardTitle 'Schedule a run'; cardEditTitle; cardMessage; cardTime; cardRepeats; repeatOnce; repeatDaily; repeatWeekdays; repeatWeekly; repeatWeeklyOn(days) (extra key, for the weekly summary); cardDate; cardDays; runsWith(preset); limitsInForce(tokens, minutes); cardSave 'Save'; cardCancel; saved; savedNotArmed; limitsTitle; capReplyTokens; capMinutes; capRunsPerDay; capTokensPerDay; capMaxSchedules; capRange(min,max); capInvalid(min,max); capStoredDefault; capStoredClamped; capsUnreadableNote; limitsSave; limitsReset 'Reset to defaults'; limitsSaved; failEmptyText, failTextTooLong, failInvalidTime, failInvalidDays, failPast, failTooSoon, failConversationGone, failNoPreset, failAssistant, failPresetRefused, failNoModel, failMaxSchedules(max), failStateUnreadable, failSealed, failUnsupported, failArmFailed, failListRefused, failAbsent, failNotEditable, failEditFailed, failCapsInvalid, failCapsUnreadable, failStoreRefused, failGeneric.

## Verification
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules/tests/runCopy.test.ts`: 33 passed.
- Mutant (in place on my own new file, restored right after): 'past' mapped to failTooSoon -> "no two codes share a message" failed (1 failed). Restored; file back to the passing version.
- `pnpm check` (NODE_OPTIONS 8192): 0 errors, 9 warnings, all pre-existing kinds (svelte state_referenced_locally in test fixtures, tsconfig overwrite notes).
- `src/lang` run: localeParity fails for ko, cn, zh-Hant, vi, de, es (and likely ja; output was cut at 8 lines). Expected until the translator adds the group and the two renamed values in all 7 locales.
- Reminders tests that pin the old title were not run (out of this step); T-R1 in a later step covers it.

## Deviations
- Extra key repeatWeeklyOn; failureText takes an optional maxSchedules argument because the command answers only the code.
- The mutant ran in place instead of on a scratch copy.
- Reverse check of the key list against plan section 5: complete.
