[EDITORIAL]
Commit read: 22cd97e1c, and the head 95ae6d61d00ecc26ad453abc97f474723eb90d76 (merge of main 865f25d6f).

# Gate 2: #3058 L50, second part (ticked local programs in schedules on a server)

Dispatch schedprogsrv-g2r1, round 1.

## Summary

- The contract holds. I found no way for the hidden browser's key to start, use, join or stop a program that isn't ticked for exactly this schedule, or to give itself the yes.
- No saved data at risk, no new leak, no stuck state found.
- Three small EDITORIAL corrections: documents, a test name, and a test table that breaks the type check. None changes behavior or needs another gate round.
- The merge changed nothing in this change: the added and removed lines are the same before and after it.
- Tests in a scratch copy of the head: 15 files passed. 9 of my 10 mutants were killed; the surviving one is E2.
- Not proven here: the live rows with a paired hidden browser, `pnpm check` and the build.

## Findings

### E1. EDITORIAL, fix-in-this-PR. Two statements in the documents are no longer exact

1. N/readme.md, "Where the answers are kept", and the header of N/mcpPrograms.cjs say that an unreadable programs file is renamed by "the next Remember or restore". Saving a schedule with a ticked program now does it too: `setRun` with `add: true` calls `setAside`, and the test "an unreadable file is left alone by a removal and set aside by a yes" proves it.
2. N/readme.md, "The question", says for a changed command, argument or variable: "the run goes on without the program until the schedule is saved again". That is enough only for a changed secret value. After a changed command, argument or plain variable the old tick no longer counts (`isTicked` compares the definition hash; `libraryProgram` gives no hash), so the user must tick the program again and then save.
- Steps: a server owner follows the readme after editing a server. Likelihood: low, because the run's report says "changed since you allowed it" and the card marks the row. Loss: one useless save.
- Closed when both places name the save of a schedule, and the readme sentence says "until you tick it again if its settings changed, and save the schedule". Plan-level: no.

### E2. EDITORIAL, fix-in-this-PR. A test name claims more than the test checks

- `runCommandsNode.test.ts`, "edit, the schedule write fails: the old yeses that the new version keeps stay, and no new one is given". It never checks the first half.
- Evidence: my mutant X2, where step 2 of an edit takes away all yeses instead of only the dropped ones, passes all 22 tests of the file.
- The source is right: `editRunInner` sends the new version's hashes in step 2.
- If it broke: only a failed edit would lose the kept yes, and the next run would report it. That is the safe direction.
- Closed when the test also expects `yeses(id)` to hold the old hash and X2 fails. Plan-level: no.

### E3. EDITORIAL, fix-in-this-PR. The commit breaks a type in an existing test

- `S/tests/runCopy.test.ts` holds a table typed `Record<RunFailureReason, true>`. The commit adds the reason `programs-refused` but not its row, so `pnpm check` should fail at the head (reasoned from the type; I didn't run the check).
- It also means that the test which goes through every reason didn't cover the new one.
- While I was finishing, an uncommitted edit by somebody else added exactly this row in the worktree (03:01:37). I read it: it is the right fix, and `failureText` maps the reason to `failPrograms`. My test runs used the committed head without it.
- Closed when that edit is committed and `pnpm check` is green in CI. Plan-level: no.

## Claims checked

| # | Claim | Verdict | How |
|---|---|---|---|
| 1 | Only `start`, `send`, `follow` and `stop` accept the runner's key; the other ten routes refuse it before the body | CONFIRMED | Read; real server test L3 executed |
| 1 | `runner` comes only from the verified key | CONFIRMED | Read `checkKnownKey` and `mcpProgramsRoute`; L7 sends false claims in the body; executed |
| 1 | An unreadable binding refuses the four routes with 500 | CONFIRMED | Read; L3 executed |
| 1 | `checkViewerKey` and its other callers are unchanged | CONFIRMED | Diff. The changed parameter order of `mcpProgramsRoute` has one caller with a limit (`send`), which was adapted |
| 1 | The runner's key has no new way to `__mcp-programs.json` | CONFIRMED for this diff | Only `run-approvals` was added, behind `checkViewerKey`. For the older routes I rely on Gate 1's check |
| 2 | `setRun`: other owners stay, no needless write, write and read errors, programs off, unreadable file | CONFIRMED | Read; P22 executed; mutant X1 |
| 3 | Create, edit and delete follow the plan's failure table | CONFIRMED | Read; T12 executed; mutants X3 and X6 |
| 3 | An error while the program hashes are worked out changes nothing | CONFIRMED by reading | Both commands compute them before any write; the card shows the general failure text |
| 3 | Every way to switch a schedule on again | CONFIRMED by reading | "Turn on again" opens the card and is an edit, so it gives the yes. Pause, resume and the main switch leave confirmation and yes as they are. After a restore the yes is gone and the run reports `program-save-again` |
| 4 | Every end of a run closes its programs | CONFIRMED | Read all `services.close()` calls of `runClaimed`, `produce`, `continueRun` and `goOn` at the merged head; T10 and R16 executed |
| 4 | Desktop path unchanged | CONFIRMED | `onServer` is false there, so `programListed` and the shell are as before; the three existing desktop test files passed |
| 4 | No secret in a log, report or Settings row | CONFIRMED | Read: errors hold route and status only. Canary test of the list passed |
| 5 | Card on Android, plain web and a server with programs off as before; stored picks kept | CONFIRMED | Read: `programsHost` is false there. Test for programs off passed, mutant X5. Android and plain web by reading only |
| 7 | 0.1.6 keeps its own rows and the new ones | CONFIRMED | Executed with the captured release. Both captured modules have the blob ids of commit 85fd31b75 |
| 8 | English texts | CONFIRMED | Read next to card, report and Settings. The warning names the server account's files, saved data and keys |
| 8 | Locales | CONFIRMED | Read the changed strings in all seven, Korean included; no lost consequence or remedy. `localeParity.test.ts` passed |
| 8 | Commit message and wiki sentence | CONFIRMED | Compared with the source. No history in new comments |

## Tests and mutants

Run on Windows through `lightrun.mjs` with `--maxWorkers=2`, in a copy of the head made with `git archive`.

- Batch 1, exit 0: nodeMcpPrograms, nodeProgramsLive, runCommandsNode, runServicesNode. 285 passed, 1 skipped (the SIGTERM case on Windows). runServicesNode prints caught connection errors to port 3000, as the author's report says.
- Batch 2, exit 0: scheduleRunCardPrograms, stdioApprovalList, RememberedPrograms, stdioApprovalStore, nodeRunnerResume, runServicesPrograms, runServicesDesktop, desktopPausePrograms, schedExternal, scheduleChecklist, localeParity. 236 passed.

| Mutant | Result |
|---|---|
| M1: `run-approvals` accepts any known key | Killed, 2 tests |
| M2: `start` doesn't compare caller and owner kind | Killed |
| M4: `stop` ignores who started the program | Killed |
| M25: a run's start accepts another schedule's yes | Killed |
| X1: `setRun` matches owners by prefix (`run:s1` also hits `run:s10`) | Killed |
| X2: step 2 of an edit takes away all yeses | **Survived**, see E2 |
| X3: delete takes the yes back after deleting | Killed, 3 tests |
| X4: the run passes the conversation's id instead of the schedule's | Killed |
| X5: the card shows the block with programs off | Killed |
| X6: create gives the yes before the confirmation | Killed, 2 tests |

I didn't rerun the authors' other mutants or their runs on the old code.

## Maintainer questions

None.

## Known limitations

Accepted in the plan or at Gate 1; I found nothing that reopens them.

- If `/api/caps` can't be read when the card opens, a save gives a yes for stored picks that the card didn't show. The page keeps the failed answer until it is reloaded, so this lasts for all saves of that page. Worth adding to the line in the PR body.
- The hidden browser's key can start a ticked program at any time, also while the schedule is paused.
- With 16 page programs running, a run goes on without its programs and says so.
- Unbinding or binding an assistant leaves the yes; the schedule can't run until it is saved again.

The PR body (`pr-body.md`) doesn't list the known limitations yet. The plan and checklist item 5 ask for them there.

## Not checked

- Live rows A1, A2, A3, A8, A11, A13 and A14 with a paired hidden browser. The page code and the real routes were tested separately, not in one browser.
- `pnpm check` and the build (CI on the PR).
- Linux and Docker: process groups and signals ran only as unit tests with fake processes.

## Artifacts

`C:\Users\yoonc\AppData\Local\Temp\risu-b715\schedprogsrv\scratch-g2`: `mut.py`, `base1.log`, `base2.log`, `mut-*.log`. I removed my copy of the repository there; the shared `node_modules` is untouched. I changed no repository file and no git state; the edit in `runCopy.test.ts` (E3) isn't mine.
