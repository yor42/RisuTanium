STATUS: DONE

# #2601 stage 3 (the answer window): finished and proven

## Summary

The interrupted coder's source was complete and matched the plan. I found no source defect and changed no source file.
The new flow test was not green (4 of 18 failed, one leftover debug block). The cause was in the test setup and is fixed.
Both new test files pass (31 tests), the existing tests of the touched files pass, and M12 to M20b are killed on assertions.
Not run: svelte-check and `pnpm check` (CODER.md forbids them; CI runs the type check).

## Fix made (only `tests/pauseAnswer.test.ts`)

- Cause of the 4 failures: `rig.writeGrants` in `nodeRunnerPauseRig.ts` writes `"grants":[]`. The client reads an array as an
  unreadable file, keeps a new grant in memory only, and the server's `grants` revision never moves. The test now writes a
  readable empty file (`{"v":2,"grants":{}}`) through a local `writeGrants`. The rig was not edited.
- Removed the leftover `describe('dbg')` block and its LF line endings.
- The fake window's "unexpected window" guard is an `expect`, so M15 fails on an assertion instead of a thrown `Error`.
- Renamed one test to "a question that was asked again says so" and dropped its unused `post` override and `reply` import.

## Plan comparison

`answerQuestion` steps: 1 (unreadable, gone, not waiting or expired), 2 (fresh view, stored offers dropped, "always"
conditions, `changeLimit`), 3 (`epoch` null), 4 (`question > 1`), 5 (`later` sends nothing), 6 (`deny`, `once` with the
`auth` of the same read), 7 (grant first, re-read, four conditions), 8 (200, 409, other or no response) all present.
`pauseAnswer` transport, `readQuestion`, `laterLabel`/`notes`/`onceBlocked` and `alertPausedCall` present;
`alertToolApproval` unchanged and still denies on close. `AlertComp.svelte` and `pausedCall.test.ts` needed no edit.

## Tests per id

| Id | File | Covered by |
|---|---|---|
| T10 | toolApprovalPausedCall | Escape, Back, Decide later, Deny, Allow once, order of buttons, unoffered answers, blocked Allow once |
| T11 | toolApprovalPausedCall | chat approval: Escape denies, no Decide later, no note |
| T12 | pauseAnswer | once body; deny and later; permissions changed while open |
| T13 | pauseAnswer | grant before post with new `auth`; grant refused posts nothing |
| T14 | pauseAnswer | `grants` +2; another epoch |
| T15 | pauseAnswer | 409 after a denial elsewhere; reply lost after the store; failed send of a waiting question |
| T16 | pauseAnswer | `epoch` null: words, no Allow once, no always, deny works |
| T17 | pauseAnswer | stored offers dropped; setting on; runnable file; no Undo copy |

All are NEW or CG tests; stage 3 has no regression reproducer.

## Mutants (each alone, named test only with `-t`, file restored)

| Mutant | Change | Killing assertion |
|---|---|---|
| M12 | `cancelAnswer` `deny` | `['deny']` vs `['later']` |
| M13 | `later` posts a deny | posts not `[]` |
| M14 | `once` uses a late read's `auth` | queued second window never opened |
| M15 | post before the grant write | "a window was opened that the row does not expect" |
| M16 | "plus 1" becomes "at least plus 1" | queued second window never opened |
| M17 | epoch comparison dropped | posts not `[]` |
| M18 | no re-read, post again | 2 posts, not 1 |
| M19 | flow sets `onceBlocked: false` | `false` vs `true` |
| M19-window | component ignores `onceBlocked` | Allow once button present |
| M19-answer | `alertPausedCall` ignores `onceBlocked` | `['once']` vs `['later']` |
| M20 | stored view spread into the view | offers not `{}` |
| M20b | stored `runClass` ignored | "always" offered (2 cases) |

Script and logs: `pauseb2/mut/s3mutants.py`, `s3mutants.log`, one `M*.log` each.

## Commands

All through `laneA/lightrun.mjs ... vitest run ... --maxWorkers=2`.

- Two new files at the start: exit 1, 4 failed / 28 passed.
- `pauseAnswer.test.ts` after the fix: exit 0, 17 passed.
- Existing, window side (tool approval windows, selected AlertComp files, alert prompts, `toolApproval`, `approvalHomeQueue`,
  `risuaccessGate`): exit 0, 20 files, 413 passed.
- Existing, schedules side (`pausedCall`, node runner, drain, intake, boot, module graph, pauses server, `nodeRunnerAppend`,
  `utilityEagerGraph`, `stackMapperEagerGraph`, and `pauseAnswer`): exit 0, 16 files, 429 passed. The two later edits to
  `pauseAnswer.test.ts` are covered by the final run.
- Final, two new files: exit 0, 2 files, 31 passed.
- Source files compared with their pre-mutant copies: identical. `git diff --check`: clean.

Not run: the rest of the 88 test files that import something near the touched files (most are App and AlertComp files that
only mount `AlertComp.svelte`, which is unchanged); PR CI runs them.

## Incident

My first mutant run was wrapped in a shell `timeout`, which cut it off during M17. Its restore did not run, and its M17 test
process was left running. I restored `pauseAnswer.ts` from the saved original (identical to the pre-mutant copy), stopped
that one process (mine, by id), and reran all mutants in the background without the wrapper. All results above are from the
rerun.

## Open points

- `nodeRunnerPauseRig.writeGrants` writes a file the page cannot read. It only raises the revision for its other users; a
  later test that writes a grant through the page on that rig needs a readable file, as this test now does.
