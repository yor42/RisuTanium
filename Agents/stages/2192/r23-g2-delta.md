[EDITORIAL]

# Gate 2 delta review, #2192

## Summary
No substantive finding. There is one editorial finding: a test title claims more than the test proves. The type-check fix (commit 93aa9648e) does not change runtime behaviour. No blockers.

Compared: 8d106496f -> b045597ff (tests, translations), merge e333b3316, and 4965e5cef -> 93aa9648ef7058274867152a8a76515d55fe3ef4 (type fix). The worktree was clean at HEAD 93aa9648e.

## Findings

### F1 EDITORIAL (known-limitation): "and no other" is not proven
- File: `src/ts/process/utility/schedules/tests/reminderNative.test.ts`, the test "a subscriber hears a round that changes what the states rest on, one that only wrote the records, and no other".
- The only step where nothing should be heard runs after `stop()`, so it proves unsubscribe. No step runs a no-change round while still subscribed.
- Mutant in `finishRemindRound` (`const changed = true || ...`): 62 of 62 tests in the file pass.
- A regression there would only make an open list re-read on every round. No acceptance row or data depends on it.
- Fix if wanted: before `stop()`, call `await runRemindRound()` again with nothing new and expect the count to stay 2. Or drop "and no other" from the title.

## Q1: added tests
- `git diff --stat 8d106496f b045597ff -- . ':!Agents'` lists 16 files: 7 `src/lang`, 7 `values-*/strings.xml`, `reminderNative.test.ts` and `RemindAndroidTest.kt`. No other production file differs.
- TS test mutants, run through a scratch vitest config with a source transform:
  - Without the `recorded ||` term: the new test fails (called 1 time, expected 2).
  - Without the host subscription in `subscribeRemindChanges`: it fails (called 0 times, expected 1).
  - Always notify: it survives (F1).
- Kotlin test: the two asserted strings are in `post()` in `RemindAndroid.kt`, inside the slice that the test cuts. `plan.visibility` is asserted as 0 (private) elsewhere in the same file. It was not executed (no Gradle).

## Q2: translations
- 7 languages x 5 strings = 35 rows, checked against `en.ts` and `values/strings.xml`. COMPLETE.
- The missed toast names no cause in any language. The de and es singular and plural branches are correct. ko, ja, zh and vi need no branch. `${count}` is kept everywhere.
- Each language uses the reminder and notification words of its `reminders` block. The "not delivered" meaning stays distinct from the "could not show" and "notifications were off" reasons.
- `listedLater` is removed from all languages. A grep of `src` outside the language files finds no use.
- The zh and zh-Hant `reminders` blocks already mix 你 and 您, so 你 in the channel description is not a new inconsistency.
- No lost distinction found.

## Q3: merge e333b3316
- Both sides changed 10 files: 8 `src/lang/*.ts`, `scheduleToolReport.ts` and its test.
- In all 8 language files, the ticket's changed lines and main's changed lines each survive unaltered in the merge.
- `scheduleToolReport.ts`: main's `runChangedFilesAtLeast` change and the ticket's `pagePostsHere()` gate are separate hunks and both are present. `git show --cc` shows no combined hunk.
- Main's added production lines do not mention `canNotify`, `deriveRemindState`, `RearmEntry`, `SchedStore`, `launchTarget`, the restore clear or the reminder modules. Its only new uses among the names I searched are `makeArm` and `scheduleArmHash` in tests, and the ticket did not change that module. Main adds no `Notification` post and no new restore path in `src/ts/drive` that I found.

## Type-check fix (93aa9648e)
Verdict: runtime behaviour is unchanged for every input that reaches both lines. The commit changes exactly 2 lines.
- `readOutcome`: the guard above already returns null unless `reason` is undefined or a string. So `typeof reason === 'string'` equals `reason !== undefined`. A `null` or numeric reason never reaches the line. `reason` is a destructured const, so it is read once. Both object shapes and their key order are the same.
- `sendRound`: the early return above removes `sealed`, `none` and passing `unreadable`. `RemindSnapshot.mode` has only `none`, `unreadable`, `sealed` and `ok`, and every return in `readRemindSnapshot` uses one of them. So at this line `mode !== 'ok'` equals `mode === 'unreadable'`. The short-circuit order is unchanged.
- This is a source argument plus the targeted tests below. I did not run `pnpm check`; CI does that.

## Commands
All through `lightrun.mjs node node_modules/vitest/vitest.mjs run ... --maxWorkers=2`.
- At e333b3316 plus the records commit: `scheduleToolReport`, `reminderNative`, `scheduleRunChanges`, `localeParity`. Exit 0, 4 files, 139 tests passed.
- At 93aa9648e: `reminderNative`, `pageCanNotify`, `scheduleToolReport` `src/ts/android/remindHost.test.ts`. Exit 0, 4 files, 125 tests passed.
- Three mutant runs of `reminderNative.test.ts`: results under Q1.

## Limitations
- No Gradle, build, `pnpm check` or device run.
- Scratch written outside the repository: `gate2/scratch-delta/vitest.mut.config.mjs`. No repository writes.

## Disposition (ticket session)

- F1 fixed: the test now runs two more rounds while subscribed. The first is heard once, because the settled reminder leaves the covered set; the second is not heard. The always-notify mutant now fails it.
- CI on 93aa9648e failed two older tests, both fixed in the tests only. `bootstrap.androidBoot.test.ts`: the reminder start of one test's boot read `schedule-state.json` on the wire of the next test (traced; 0 of 3 runs pass without the stand-in, 3 of 3 with it). `nativeImportRoute.svelte.test.ts`: its fake host did not answer `remind.clear`, so the restore stopped at the 15 s limit as designed; the fake now answers it, as the host does (103 of 103 pass).
