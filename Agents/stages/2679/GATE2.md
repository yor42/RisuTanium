[REJECT]

Commit read: 2271a680c (diff c13c1c53d..2271a680c, PR #3087). Gate 2, round 1.

## Summary

The access path is sound: I found no way for a schedule to reach a folder that is not remembered for its own assistant, and the native run and the count end on every end of a run. Two things block:

- S1: the card says unapproved changes, changes over the limit, large files and program files are refused. With auto-approve on (merged in #3052) they all run, on real files.
- S2: the type check in CI is red, on a test line that also proves nothing.

Both are small fixes. The rest is editorial.

## Findings

### S1. SUBSTANTIVE, defect, blocks-merge. The card states limits that do not hold with auto-approve on

- Plan-level: no (plan design 7 already asks for "the true limits of changes and Undo").
- Contract: MC-17060 (one clear warning that says what can happen), MC-17053 (built "with a warning"), brief question 5. The behavior itself is ruled and is not the finding: MC-17071 (the choice counts for scheduled runs) and MC-17072 (no count limit).
- Steps: turn on "Auto-approve file changes" or "everything" for the assistant or the chat; open the schedule card on the desktop; turn on File operations with a remembered folder that has no saved approval.
- Likelihood: occasional. It needs two switches, both ordinary, and the auto-approve choice may have been made long before.
- Expected: the card says what the run may do. It says (`cardFilesLimitsDesktop`): "At most 20 file changes per run... Changes you haven't approved in advance, files over 5 MB, moves included, and program or script files are refused."
- Observed (executed, probe 1, real gate, client and journal over the fakes): no saved approval, limit 20, auto-approve "files". 25 of 25 new files were written, and so was `run.bat`. Only the delete was refused.
- From source, not executed: a move of a file over 5 MB is also let through, with no Undo copy (`previewFolderWrite` gives `no-copy`; the auto-approve branch in `decideToolCall` does not look at it).
- Loss: real files overwritten without limit while nobody watches, more than the 50 changes Undo keeps, after the card said this could not happen.
- Scope: `ScheduleRunCard.svelte` has no reference to auto-approve. The Node sentence (`cardFilesLimits`) has the same gap from #3052; that is older and not required here, though the same condition could cover it.
- Closure: when `effectiveAutoApprove` for this conversation and assistant is not "ask", the desktop card shows a true sentence instead: changes run without asking and without a limit, program files and large files included, some without Undo; files are never deleted. One card test with the choice on and one with it off. No cap or block is asked for.

### S2. SUBSTANTIVE, defect (broken CI) and verification-gap, blocks-merge. Type check fails, and the same line asserts nothing

- Plan-level: no.
- Contract: green CI before merge; plan test F4.
- Observed: CI job "Check, build and release check" failed at Type check: `runFolderGrants.test.ts:196:47 Property 'sha256' does not exist on type '{ text: string; perm: number; }'`. The build steps after it were skipped. This was the only type error.
- The line is `expect(files['a.md']?.sha256 ?? sha('v0')).toBe(sha('v0'))`. `sha256` never exists, so it always compares `sha('v0')` with itself. "The file stays" is not proven. The lines beside it do prove the refusal (`false`, `no-row`).
- Closure: compare `.text` with `'v0'`; type check and build green.

### E1. EDITORIAL, fix-in-this-PR. An offline folder is reported as "the workspace folder isn't available"

- Steps: a remembered folder is on an unplugged or unreachable drive when the run starts. Occasional.
- Executed (probe 2): the report reason is `folder-missing`, whose text names the workspace folder. In the desktop app the folder is a remembered one, and a workspace is a different feature.
- Fix: a text that fits both, or a reason of its own for `lacking: 'failed'`. Nothing is lost except a clear hint.

### E2. EDITORIAL, fix-in-this-PR. The web search half of the required warning is not tested

- The card test sets `webSearch: true` in a mocked `prepareRun`. Replacing the condition in `runArmHashOf` with `false` left all 207 card and `runCommands` tests green (my mutant).
- By reading, the condition is right: it matches `buildResponsesBody`, the only place that adds the provider's search tool.
- Fix: one row on `runArmHashOf` or `prepareRun` with search on and off.

### E3. EDITORIAL, fix-in-this-PR. German warning sentence

`cardFilesOnlineWarning` in `de.ts` ends "können sie dazu bringen oder dazu, Dateien zu ändern", which does not read as a sentence. For example: "können sie dazu bringen, das zu tun oder Dateien zu ändern".

### E4. EDITORIAL, known-limitation. "Undo is no longer available" can be said too early

- `grantRunChanges` treats a failed grant list, and a folder whose state is `root-missing`, like removed access. Executed (probe 3): both turn "undo" into "gone". Undo can come back once the folder is reachable and has been opened again.
- In the held-runs dialog such a run is also dropped from the notice on closing; it stays under Recent folder changes. Rare. One line in the PR body is enough.

### E5. EDITORIAL, known-limitation. Large runs over several folders

- If every entry of one folder has left the journal while another folder still has entries, the first folder gets no line, and the failed-run notice says "N files" instead of "at least N". This follows from the per-folder id chain (`lastLanded` key); not executed. It needs more than 50 changes.
- If all entries are gone and the changes were auto-approved, nothing is shown, because `auditShowsRunWrite` does not count `auto`. That function is unchanged by this PR.

## Answers to the brief

1. **Reach.** No unremembered folder is reachable. `openRunFolders` filters on subject and `remembered`; the native `run_open` checks the subject again. An alias outside the run resolves to no target. Authority is read fresh for each call, so a switched-off schedule or File operations refuses the next call (`tools-off`, `files-off`). A removed grant is refused by the native handle, a saved approval by the list read before each cover. A restore or a deleted assistant fails `folderGrantSubjectHolds` in the gate, the client and right before the native write. Sub-tasks are read-only and get no grants. What goes past saved approvals is auto-approve only, as ruled; see S1.
2. **Close and count.** Ended on a reply, a failure, a throw, a stop and a loop that cannot be built (tests, and mutants below). A timeout takes the same abort path as a stop; that is reasoning, no test names it. `close` is idempotent. A native open that hangs would hold the run; the runner does not race it.
3. **Others unchanged.** Only the desktop boot passes the opener. Without it, without files or without an assistant there is no grant call (F3). The `advertisedFor` filter acts only when `folderDelete` is `false`, so chats keep `folder_delete`. `startGrant` defaults to "reply". The Node branches of `scheduleToolReport` read the same functions as before. Android writes no such reply id and reads no journal for a failed run.
4. **Undo.** Limited to the owner, the folder and the run. Imported replies count attempts from 1, so attempt 0 cannot collide. The id is written once per occurrence; Run now sends an ordinary message and is not offered for a failed run. A copied or imported conversation points at the same run and shows only what this device's journal still holds. I found no regenerate path in the Utility conversation store that reuses a turn id.
5. **Card and locales.** Folders, new-file allowance, Undo limits (50, 50 MB, 30 days in `FOLDER_UNDO_CAPS`), the online warning and the restore sentence are true. The limits sentence is not (S1). The seven locales match `en.ts` in meaning, and the quoted labels match each locale's own; only E3.
6. **Tests.** Mostly yes; see the survivors below, S2 and E2.

## Evidence

Executed through `lightrun` from the worktree with `--root` on a copy of 2271a680c outside the tree. No repository file was changed; the worktree is clean at 2271a680c.

- Unchanged code: 118, 227 and 99 tests passed (14 files).
- My mutants, 14: 9 killed. The session's earlier survivor "ended row" is now killed.
- Survivors, 5:
  - close after a stored reply, and close in `finally`: each is covered by the close before the report, so they are redundant on tested paths.
  - web search condition: E2.
  - `olderGone` over several folders, and the word "run" passed to the Undo panel: untested wording, not required.
- Probes 1 to 3: results in `probe.log`.
- CI at 22:5x: type check failed (S2); the six unit test shards were still running, so their result is not part of this review.
- By reading only: the native `run_open`, the restore seal, the large-file move in S1, E5.
- Not checked: the real Windows app (W1 to W3 of the plan).

## Non-blocking improvements

- PR body: name auto-approve under "Which folders" or in the known limitations; it now lists only the saved approval and the new-file allowance.

## Maintainer questions

None. MC-17071 and MC-17072 already settle that auto-approve counts in schedules.

## Artifacts

In `C:/Users/yoonc/AppData/Local/Temp/risu-b715/schedfolders/review1-scratch/`: `probe1.test.ts`, `probe.log`, `mut.py`, `mut.log`, `ci.log`. The source copy and its `node_modules` link were removed.
