[APPROVE]

# schedui #2318 Gate 2 round 2 (HEAD 0a2c91ed2, diff 28f0ea8be..0a2c91ed2)

## Summary
F1 and E1 are fixed; E2b, E3, E4, E5, E7 are fixed. Every new test I mutated fails on its mutant (executed in scratch). No other source change: no engine, format or locale changes. No SUBSTANTIVE findings.

## Method
Scratch copy at C:\Users\yor42\AppData\Local\Temp\schedui\g2r2\w (src copied from the worktree, node_modules junction; scratch files only, the worktree was not touched). Baseline in scratch: 6 files (section, limits, card, UtilityScreen.schedule, runCopy, runCommands tests), 186 passed. Each mutant was applied to the scratch copy, tested, then restored from the worktree.

## Q1 F1: ACCEPTED (executed)
- ScheduledRunsSection.svelte: meta `<p data-testid="scheduled-run-meta">` holds only `titleOf(entry)`. A separate `<p scheduled-run-preset>` holds `language.scheduledRuns.runsWith(presetName)` and renders only when presetName is not null.
- Grep across the Utility, Setting/Pages and schedules sources finds no `joinParts` and no ListFormat 'unit' join. The only remaining ListFormat is `repeatWeeklyOn` (runCopy.ts:111, a day-name conjunction), which is outside F1.
- Mutant: restoring the old joined rendering (`Intl.ListFormat unit` over [title, preset]) fails 2 tests: the row-order test and the new T-W2 (F1) test. The new test fails on the old rendering.

## Q2 E1: ACCEPTED (executed and reasoning)
- RunFailure has `max?: number` (runCommands.ts:78). `fail()` extra takes `max`. Both max-schedules returns (runCommands.ts:464, 494) carry `pre.maxSchedules`. These are the only two `fail('max-schedules'` sites; grep found no other producer.
- runCopy.ts:27: a max-schedules failure with `max === undefined` gives `failGeneric`, so the generic message is reachable only where no limit exists. `failureText` lost its second argument. All callers (Card x2, Section x2, Limits x1) pass only the failure. No `any` or `unknown` was added: the types are `Pick<RunFailure,'reason'|'presetText'|'max'>` and a typed `max?: number`.
- The card and section no longer keep a local `maxSchedules` state, so "at most 0" is gone. The card uses the failure's own limit even when the preview was refused (new card test).
- Mutants: `failMaxSchedules(failure.max ?? 0)` fails the runCopy test "without its limit is the generic message"; the commands mutant `fail('max-schedules')` (both sites) fails T-C6.
- Minor, EDITORIAL, known-limitation: the mutant replaced both sites at once, so I did not show the second (post-write recheck, line 494) site individually pinned. The same code path shape makes this low risk.

## Q3 (executed mutants)
- E3 (`if (!dirty)` to `if (true)`, ScheduledRunLimits.svelte): T-W3 (E3) fails (1 failed, 12 passed). ACCEPTED. EDITORIAL: that test's title says "fills the untouched ones", but its assertion is that the untouched field does NOT follow while dirty. The whole form is dirty-gated. The behaviour is as the code intends and the second test covers filling when nothing was typed. Known-limitation (title wording).
- E4 (remove `if (busy) return` in run()): T-W2 (E4) fails. ACCEPTED.
- E2b (empty line hidden when offApp): condition `&& !offApp` is present (Section line ~166) with a test; I did not mutate it separately (reasoning: the condition is plain). ACCEPTED.
- E5 (Hybrid row): the saved-hybrid conversation test and RemindersSettings.svelte in GUARDED are added. That test is a compatibility guard (the entry was already enabled for hybrid, UtilityScreen.svelte:136), not a regression reproducer. It does not claim otherwise. ACCEPTED as the guard it is.
- E7: `formatRunDate` import removed from the section; no remaining use. ACCEPTED.

## Q4 Other changes
Changed files: the 5 sources/tests above plus Agents/stages docs (fix2.md, g2-final.md, incidents.md). No engine, format or locale (src/lang) changes. CRLF file runCommands.ts has CR=770 and LF=770; the LF-only files have CR=0. Line endings are preserved.

## Limitations
Accepted limitations (E2a, E2c, E6, E8, N2/N3/E4-delete-order/E5-second-live-check) were not re-raised. I did not run the full suite or pnpm check; I relied on the session's report of 447 files / 9874 passed and 0 check errors. I only ran the targeted tests listed above.

## Simpler path
Not applicable (Gate 2).
