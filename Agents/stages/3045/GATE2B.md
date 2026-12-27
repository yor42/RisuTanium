[APPROVE]

# Gate 2 fix check, #3045 / PR 3079, commit db96ff8a8af40911752bd1cb41a5255dd4398404

Scope: `git diff 826160fab db96ff8a8` (11 files, 30 insertions, 18 deletions) and the PR body. Only the fixes were checked, not the whole change again.

## Summary

E1, E2, E3 and M1 are resolved. The fixes broke nothing. No blockers. CI on this commit was still running at the last look, and the Windows checks W1 to W3 are still open.

## Findings from round 1

| Id | Result | Why |
|---|---|---|
| E1 | RESOLVED | `serviceWhy['private-address']` now says the server "is on a local network this run wasn't allowed to reach". See below for each host. |
| E2 | RESOLVED | `cardToolsNoteDesktop` no longer names the assistant's settings. It says the run uses the built-in tools and the ticked servers without asking, which is what `unattendedLoopFor` and `decideServiceCall` do on the desktop. |
| E3 | RESOLVED | The PR body now says the private-address permission is read for every request, and the http host name's permission once per run when the server is connected, as in a chat. This matches `runServices.ts`, `prepareHttpAccess` and my probe of round 1. |
| M1 | RESOLVED | The new row in `nodeRunnerRun.test.ts` fails when the `node === undefined` guard is removed, on the intended assertion (`usage` of the conversation is no longer undefined). |

## Are the new texts true on every host?

- **E1 on the Node server:** true. The run was refused because the server's `privateProxy` is off.
- **E1 on the desktop:** true. The run was refused because neither the app-wide switch nor the server's own permission allowed it.
- **E1 in a saved reply that moves to another host:** true. The sentence speaks of "this run" and names no host, so it stays right wherever the reply is read, Android included. Only the reason code is saved, so older replies show the new sentence too.
- **E1, what was given up:** the reply no longer hints at who can allow the address. The card still says it for each host (`cardExternalPrivate`, `cardExternalPrivateDesktop`).
- **E2:** shown on the desktop card only. The Node card keeps `cardToolsNote` unchanged. The restore sentence is still true: a restore removes the permission stored with the schedule and turns the run off.
- **Seven locales:** both strings changed in each and say the same as the English. None still mentions "this app's server" or the assistant.
- **Function to plain string:** the only caller, `ScheduleRunCard.svelte`, and its test were changed with it. No other use exists in `src`.

## Evidence

| Run | Result |
|---|---|
| Worktree: `nodeRunnerRun`, `ScheduleRunCard`, `localeParity`, `runServices` | 4 files, 262 passed |
| Scratch, `scheduledRun.ts` of this commit with the guard removed: `nodeRunnerRun` | 1 failed (the new row), 77 passed |

The new row is a guard: it also holds for the code before this PR.

CI of PR 3079 on this commit: the unit shards, check, build and image jobs were pending. `pnpm check` was not run here, so the type change of `cardToolsNoteDesktop` is confirmed by reading its only caller, and by CI once it ends.

## One note, no action needed for this check

The PR body still says the independent review is "still to come" and has the three CI boxes open. Update that when the PR leaves draft.

## Artifacts

Added in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/desktoolsa/gate2/`: logs `t5.log` and `m5.log`; `copy/` now holds the schedule folder of this commit with the mutant in place, and its `node_modules` link is removed. The worktree is unchanged: `git status` is empty and HEAD is the reviewed commit.

Commit read: db96ff8a8af40911752bd1cb41a5255dd4398404. [APPROVE]
