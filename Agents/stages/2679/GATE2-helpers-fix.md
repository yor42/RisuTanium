[EDITORIAL]

# Check of the review fixes, commit 16164b21a (#2679)

## Summary

The code in this commit does what it says, on every return path. One EDITORIAL finding: one test title claims an order that the test does not check. It is a small test edit and needs no new review. No SUBSTANTIVE finding, no hold, no Maintainer question.

Snapshot: worktree helperfold, HEAD 16164b21ad0a1a9cf1340242090da7ae4a68b42b, clean before and after. Parent f556f5c22. Windows, vitest 4.1.12, model and native side fake.

## Finding

### E1. EDITORIAL, fix-in-this-PR: two result paths have no test for the order

`src/ts/process/mcp/tests/subTaskFolder.test.ts:384` (title) and `:393-400` (checks).

- **Failed request.** The title says the list stands "before any text of the sub-task". The check looks for a line starting with `Reason: `; when there is none, `own` is -1 and the check passes. The old text (`Error: delegate_task failed: <reason>`, then the list) has no such line, so this row also passes with the old order. Executed: mutant `errlast` survived, and the row passes with the whole old `subRun.ts`.
- **Success after the last round** (`child.windDown`, `subRun.ts:67-68`). No row here sets `windDown`; `subRun.svelte.test.ts` does, but only without changed files (by reading). Executed: mutant `partialfirst`, which puts the list after the sub-task's text there, survived.

Failure scenario: a later edit puts the provider's text or the partial answer before the list again. A sub-task that repeats file text ending in "File changes the sub-task made: ..." can then name a change nobody made, and CI stays green. Today's code is right on both paths.

Closure: for the failed request, check that the last line is `Reason: the service is down`; add a row that sets `request.toolLoop!.windDown = true` and returns a success. `errlast` and `partialfirst` must then fail.

## Answers

1. **Order of the result: correct.**
   - All return paths of `runSubTask` read: stopped, round limit, end of the turn, failed request, partial success, success. Only fixed text of our own stands before the list.
   - With changes, a failed request starts with `Error: delegate_task failed.`, which still matches `/^Error\b/` in `isErrorResult` (`mcp.ts`). Without changes the text is the same as before.
   - Outcome and error count: `dispatchOutcome` looks at the abort signal, a tag, the exact text `Stopped before delegate_task ran.` and the start of the text. `delegate_task` sets no tag. `reportToolStep` counts by that outcome. A success now starts with `File changes ...` or the frame; neither is read as an error.
   - Partial marker: still the first line. No code outside `subRun.ts` reads it, the frame or the list heading (searched `src` and `server`). Nothing depended on the old order.
2. **`folder` on `StepTag` and `ToolStep`: correct.**
   - Set at one place (`folderclient.ts:643`), after a successful write, and not for a workspace folder. `mcp.ts:638` and `reportToolStep` pass it on only with outcome `ran`.
   - Tags live in a `WeakMap`. Steps are kept in four places: the live list (`utilityConversation.steps`, memory), `runSteps` and the schedule's `stepRows` (both through `storedStep`, which picks name, summary, outcome and via), and `scheduledRun.ts:916`, which takes only the outcome.
   - Executed: the stored reply of a schedule has steps with `name`, `summary`, `outcome`, `asked` or `reason`, and no `folder`.
3. **Corrected comments: true.** `toolCapability.ts`, `unattendedRun.ts`, `toolLoop.ts` and `subRun.svelte.test.ts` match the source. `readOnly: true` is set only by the three schedule callers. The folder name is matched exactly, so "the name the call addressed the folder by" holds.
4. **Tests: they prove their titles, except E1.** The desktop test ("the run goes on") does not check a further request after "deny", but it happens: the probe saw three requests for both answers, the third with the matching note.
5. **Handoff, new section: true.** Checked against source: rights, gate, `helper` written only by `turnScope.ts`, steps, `readOnly`, 100 stored steps, 50 Undo entries. The bracket reason is sound. `GATE2-helpers.md` has the same text as the first review. Not checked: the PR number, since no network was allowed.

The commit message matches the diff.

## What I ran

All through `lightrun.mjs`; none ended with 75.

| Run | Result |
|---|---|
| subTaskFolder, toolGateFolderGrant, desktopPauseSubTask, subRun.svelte | 167 passed, exit 0 |
| `oldsub`: old `subRun.ts` under the new subTaskFolder test | 4 failed, 23 passed; the failed-request and end-of-turn rows pass (the latter has no sub-task text) |
| `framedlast`, `caplast`, `errstart` (list last on success; list before the marker; list before `Error`) | killed |
| `errlast`, `partialfirst` | survived, see E1 |
| `delegtext` (survived in the first review) | killed |
| `notag`, `nofwd` (folder not set; not passed on) | killed |
| `approver`, `covers`, `runid` on desktopPauseSubTask (state read from the child) | killed |
| `reqs` probe: prints requests and the stored reply for "once" and "deny" | 3 requests each |

By reading only: the outcome and error-count trace, the step consumers, the comments, the handoff.

Not checked: type check and full suite (CI), a real provider, the real app, the native side, the pause on the Node server, and everything the first review accepted.

## Artifacts

In C:/Users/yoonc/AppData/Local/Temp/risu-b715/helperfold/g2/: `fix-mutant.config.mjs`, `fix-old-subRun.ts`, `fix-clean.log`, and one `fix-<mutant>.log` per run. No repository file was changed.
