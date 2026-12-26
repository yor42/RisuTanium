DONE: T35 added, M25 killed

## Summary
One test added to src/ts/process/utility/schedules/tests/nodeRunnerBoot.test.ts, in describe 'the pauses seam of the booted runner':
'the page probe reads a ticket the pause seam holds as held, until its release'. It uses the real seam that bootNodeRunner built
(booted.nodeRunner.pauses(), with the pause capability on) and reads the probe before hold, after hold and after release.
No application code changed. CRLF kept (800 lines, 800 CR).

## Evidence
Command (both runs): node C:/Users/yoonc/AppData/Local/Temp/risu-b715/laneA/lightrun.mjs node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules/tests/nodeRunnerBoot.test.ts --maxWorkers=2
- With the test: exit ok, 36 passed (36).
- M25 (scheduledRunBoot.ts: createNodePauseSeams(tickets) -> createNodePauseSeams(new Map())): exit 1, 1 failed | 35 passed.
  Killing test: the new T35. Failing line: "expected false to be true" at expect(page.probe?.()).toBe(true) after hold.
- Boot file restored from a copy outside the repository; git status --short lists only the test file (14 insertions).

## Open items
T35 is a compatibility guard (passes on the current code), not a reproducer. pnpm check not run (type check is CI's).
