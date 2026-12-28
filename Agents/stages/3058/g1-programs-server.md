[EDITORIAL]

# Gate 1: #3058 L50, second part (ticked local programs in schedules on a server)

Dispatch schedprogsrv-g1r1, round 1. Plan `reports/plan1.md`, sha256 b55fac13... (checked). Source: cfe725860, clean tree before and after.

## Summary

- I could not break the mechanism. In the plan's design the hidden browser's key can't write a yes, can't start for another owner and can't touch a page's program. No half-way state of a save, edit or delete starts an unticked program or loses a schedule.
- I built the plan's server rules in a scratch copy and ran them with real processes. They hold.
- Four small corrections to the plan (E1 to E4). None needs a new design or another gate round.
- No SUBSTANTIVE finding, no new-risk hold, no Maintainer question.

## Findings

### E1. EDITORIAL, fix-in-this-PR. No test uses a yes of another schedule

- The contract is "a yes for exactly this schedule" (requirement 1, the plan's invariant 2). A7, T1 and T3 cover a missing yes, another argument, another environment value and another kind of owner. None has a yes for `run:A` and a start for `run:B`. No mutant covers it.
- A mutant that compares only the hash for `run:` rows would pass every server test in the plan.
- The design itself is right: `isRemembered` compares owner and hash, and my prototype answers 403 `approval-needed` for `run:B`.
- Closed when P22 has that case, plus a mutant "a `run:` start ignores the owner of the row".

### E2. EDITORIAL, fix-in-this-PR. The warning names too little

- `cardProgramsWarningServer` says "The program has the server's rights: it can read, change and delete the app's saved data and keys, and use the internet." The program can reach every file that the server's account can reach. On a server that runs under the user's own account, that includes personal files.
- N/readme.md says that a program isn't limited to granted folders, and `ownPrograms.warningHost` says "all the rights of the server's account". The desktop warning names "your files".
- Rule: the core rule (MC-17060) says that a danger the warning leaves out is fixed by naming it there.
- Steps: tick a program on a server outside a container. Likelihood: normal use. Loss: none by itself; the user decides on incomplete information.
- Suggested sentence: "The program has the server's rights: it can read, change and delete every file the server's account can reach, including the app's saved data and keys, and use the internet."

### E3. EDITORIAL, fix-in-this-PR. "Nothing was changed" isn't certain

- `failPrograms` and the row "Edit or delete, step 2: Unchanged" assume that a failed request did nothing. `post` in M/nodePrograms.ts also rejects after 10 seconds or a lost connection, when the server may already have removed the yes.
- Steps: the answer to step 2 of an edit or delete is lost. Likelihood: rare. Loss: the unchanged schedule may run without its program and report "needs your permission again". This is the safe direction.
- Suggested text: "Couldn't update the permission for this schedule's programs, so the schedule wasn't changed. Try again." Add the lost answer to the failure table.

### E4. EDITORIAL, fix-in-this-PR. More readme sentences become wrong

- The plan names three places in N/readme.md. These also change:
  - "How long a program runs": a run's program ends with the run, and the 17th program doesn't end a run's program. "Refused only when all 16 are answering a call" is no longer true for a run.
  - "Sharing": a run's program is never shared.
  - "The question": the yes for a schedule is its tick and save, with no question.
  - "Where the answers are kept": the file also names schedules.

## Non-blocking improvement (advisory)

- **A save can store a yes for a program that the card didn't show.** Steps: `/api/caps` can't be read when the card opens, the schedule has stored program picks without a yes, and the user saves. `servicesInput` then returns all stored picks, and step 5 stores the yes although no program list or warning was shown. This needs a failed caps read, and the user ticked the program for this schedule earlier. Rare.
  - Benefit: a yes always follows a visible list. Cost: one more flag from the card to the command, and the user saves again later. One line under known limitations is enough.

## Claims checked

| # | Claim | Verdict | How |
|---|---|---|---|
| 1 | Today all 13 routes refuse the hidden browser before the body is read | CONFIRMED | Read: `mcpProgramsRoute`, `checkViewerKey`; existing test L3 |
| 1 | With the plan, nine old routes and `run-approvals` stay closed, and four judge owner and program after the body | CONFIRMED as designed | Read; T9 and M1 fit |
| 1 | No other way for that key to write `__mcp-programs.json` | CONFIRMED | Read: storage names must be hex (`isHex`), so the key routes can't name the file; `refuseRunnerWrite` allows only the tool log and the undo journal; restore clear and own-list are viewer routes; the workspace engine is confined to its own root |
| 1 | An unreadable binding answers 500 | CONFIRMED for a read error | Read: `readBinding`. A binding file with broken content counts as "no runner bound", so that key then passes as a page on every viewer route. This exists today and the plan doesn't change it |
| 1 | The hidden browser's key can't become a page's key | CONFIRMED | Read: a new pairing and an unpairing remove the old key from the known keys; `/api/login` needs the password |
| 2 | Save, edit, delete and failure tables | CONFIRMED, except E3 | Read against `createRunInner`, `editRunInner`, `deleteRunInner` |
| 2 | Only `deleteRun` deletes a `run` item; only the card creates and edits runs | CONFIRMED | Searched all callers of `deleteSchedule`, `createRun`, `editRun` and all writers of `utilitySchedules` |
| 2 | Import and restore | CONFIRMED | A `.bin` import keeps the page's schedules, and both `.bin` and `.rtb` clear the yeses through `clearWorkspaceStdioApprovalsForRestore`. The run then reports the missing yes |
| 3 | Hash at save, at the run and on the server are equal | CONFIRMED | Save and run use `prepareStdioAccess` and `commandEnvOf`. `stdioSpecHash` and `programHash` build the same text with the same sort. Existing test P17 passed (executed). The platform doesn't enter the hash |
| 4 | Own process per start, nothing joined, nothing stopped | CONFIRMED | Executed with the prototype: module and two runs of one schedule gave three processes; ending one left the other two alive |
| 4 | Limit of 16 | CONFIRMED | Executed: a run at the limit gets `too-many`; 20 page starts didn't end the run's program |
| 4 | Every end of a run ends the program | CONFIRMED | Read: `close()` on every exit of `runClaimed`, `produce` and `continueRun`. The stop request isn't awaited; if it is lost, the sweep ends the program after 2 minutes |
| 5 | `nodeProgramState` may stay `absent` | CONFIRMED | Read: runServices.ts never asks it. `createNodeProgramLink` doesn't either, and an injected shell skips the desktop's native grant |
| 5 | Desktop start check unchanged | CONFIRMED as designed | The new branch needs `isNodeProgramsPage()` and `isRunnerPage()`, both false there |
| 6 | Tests fail for the named mutants | CONFIRMED by reading, M1 to M24 | One mutant is missing, see E1 |
| 6 | T1 fails on the base | CONFIRMED | Executed again: 400 `bad-request` |
| 7 | 0.1.6 is commit 85fd31b75 | CONFIRMED | Tag v0.1.6, version 0.1.6 in package.json; module blob 22bd0530 |
| 7 | 0.1.6 keeps its own rows and the new one | CONFIRMED | Executed on modules I extracted from git: list, its own yes, Remember, revoke, restart, restore clear. It answers 400 to a `run:` revoke |
| 7 | The capture 0.1.6.json.gz holds both modules | CONFIRMED | Opened. I didn't compare the blob ids inside it |
| 8 | Texts against the copy rules | CONFIRMED, except E2 and E3 | Read next to the desktop texts and the components |
| - | Places that know only `ws:` and `mod:` | CONFIRMED, complete for the literal prefixes | Searched `src/ts`, `src/lib`, `server/node` without tests |
| - | PR #3133 | Overlap confirmed | It changes S/scheduledRun.ts and all eight language files, but not the card. It is open |

## Simpler path

None found that keeps the requirements. One request after the save instead of two would be shorter: the app itself would still start nothing unticked, because the run also reads the confirmation. But a failed last step would leave a yes for an unticked program, which the hidden browser's key could use. Requirement 3 rules that out.

## Maintainer questions

None. Two behaviors have no ruling of their own but follow from the brief's fixed requirements:

- A run at the limit of 16 goes on without its program instead of ending an idle page program (requirement 4).
- A delete stops when the yes can't be taken back (requirement 3). This also applies to schedules without programs. A server without the route or with programs off doesn't block it.

Recommended: keep both and record them, as the plan proposes.

## Not checked

- No running server with a paired hidden browser: the Live rows A1, A2, A8, A11, A13 and A14 are open.
- The prototype covers only the owner, key, process and limit rules of stage 1. `setRun`, the routes, the page code, the card and Settings don't exist yet and were judged by reading.
- Line estimates, and the diff of PR #3133 beyond its file list.
- `pnpm check` and a build (not allowed by the brief).

## Evidence and artifacts

- Executed: `scratch/drv/compat016.cjs` and `scratch/drv/base.cjs` on my own copies; `scratch-g1/run.cjs` on the prototype (Windows, real processes, none left over).
- Executed: vitest through lightrun on `nodeMcpPrograms.test.ts` and `runServicesPrograms.svelte.test.ts`: 2 files, 244 tests passed. This shows the base is healthy, nothing about the plan.
- Artifacts in `C:\Users\yoonc\AppData\Local\Temp\risu-b715\schedprogsrv\scratch-g1`: `patch.cjs`, `run.cjs`, `proto\`, `v016\`, `save2\`. No repository file was changed.
