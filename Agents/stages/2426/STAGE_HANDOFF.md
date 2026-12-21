# #2426 / #2433 stage handoff (branch `claude/schedcopy`)

- #2426: product question asked; ruling MC-14230 (`Agents/mc/schedcopy.md`): nothing shown for `intake-held` and sync-owed events. No code, no en.ts keys, no locale changes. Closed by the PR.
- #2433: tests only. New `src/ts/process/utility/schedules/tests/scheduleClaimedRunToast.test.ts`: the real runner over the native claim port (2 s poll), the content reconcile, the commands, `showReport` and `installRunNotices` with a post spy; the host, the intake delivery and the preparer are faked.
  - I1: a claimed Once run, reconcile refusal (`no-slots`) and the poll running, request fails: no null sent, run not aborted, exactly one `Scheduled run failed` toast.
  - G2: stop, delete and pause of a claimed run end `failed: stopped` and post nothing.
- Mutants (each reverted): the reconcile nulls a claimed id (I1 red), the outcome toast dropped (I1 red), the `failed: stopped` silence removed (G2 red x3).
- Limits: the native host and the real intake are faked; a pass says nothing about the device.
- Leftovers: none.
