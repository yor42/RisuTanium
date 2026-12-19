DONE. Step 5.
Files: UtilityScreen.svelte (Schedule button + ScheduleRunCard mount; runsSupported() probed in an $effect, async, so button appears after the probe resolves), new UtilityScreen.schedule.svelte.test.ts (4 tests, T-U1), runDormancy.test.ts (UtilityScreen added to GUARDED), runCommands.test.ts (T-C3p third case: failRead -> store-refused, no writes), runCommands.ts (header comment only).
Verify: vitest src/lib/Utility + schedules: 108 files / 1847 tests passed. pnpm check: 0 errors, 9 warnings (pre-existing fixtures/tsconfig).
M23 (button rendered regardless of runsSupported): unsupported test failed (1 failed, 3 passed); reverted via Edit.
Red-before-green: on base, the file would fail at module resolution? No: the test mocks ../ScheduleRunCard.svelte (exists) so it loads; on base the supported/saved tests fail on "no Schedule button" (real red), and the unsupported test passes on base (guard only, passes before and after). Not run against base; reasoning only.
Not done: no mutant for N1 third case (not run).
