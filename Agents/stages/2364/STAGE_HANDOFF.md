# Stage handoff, #2364 (claude/flakes2)

- Change (tests only): `characterBulk.export.svelte.test.ts` T4-G1 pins `Date.now`; `scheduledRun.test.ts` T18 awaits the request mock with `vi.waitFor`; `toolGrantsV2.test.ts` flushes the audit log in `afterEach`. MC-13820.
- Evidence: the three files pass repeated runs; causes by mechanism (see MC entry), not reproduced on base. Leftover: watch shards for recurrence.
- Next: merge on green CI.
