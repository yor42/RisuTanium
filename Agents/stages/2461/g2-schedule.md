[EDITORIAL]
d5c735da48f22927ff32631005026013f4553d88

# Gate 2: part 2 of #2461, a schedule may change characters and settings (desktop)

Read against merge base e2ec4ee0c. READ = opened in source, EXECUTED = run by me, INFERRED = reasoned.

## Summary
- No finding blocks. All three core-rule questions get a no: no saved data at risk, no leak or outsider path, no stuck app.
- All four critical contracts hold. I also ran two paths end to end that the PR's tests cover only in pieces: real placeholders, and a module placeholder. Both work.
- Three EDITORIAL findings: one help text that is no longer true, missing tests for wiring that works, and one unused option.
- The type check was not run by me or by the coders. PR CI has to show it, together with `localeParity`.

## Findings

### E1 EDITORIAL, fix-in-this-PR: the help text of "Read app data" says the user applies every change
- READ: `assistantReadsAppDataHelp` in src/lang/en.ts ends its list of suggestions with "you apply each one yourself".
- Steps: switch the schedule option on, then read the help beside "Read app data", the setting the new line `cardAppDataReadingOff` sends the user to. Likelihood: normal. Loss: none; the schedule card's own warning is right.
- The sentence was already untrue with "Auto-approve everything" (#3052). This PR adds a second exception.
- Smallest correction: "you apply each one yourself, unless you turned on auto-approve or let a schedule make changes". The translators are working on these files now.
- Closure: read the string in the 8 locales.

### E2 EDITORIAL, fix-in-this-PR: some wiring has no test that can fail
The code is right. These mutants survived the PR's own tests (EXECUTED):

| Mutant | Files run | Result with my scratch test |
|---|---|---|
| `buildLoop`'s snapshot reports `appData` although the switch was turned off during the run (S/unattendedRun.ts) | runCardApply, unattendedRun | killed |
| runner doesn't load a module placeholder (`acquireModule`) | runCardApply | killed |
| runner doesn't offer a loaded character for put-back | runCardApply | killed |
| runner loads only once instead of twice | runCardApply | no test written |
| runner ignores a refused character load | runCardApply | no test written |
| `persisted` check removed for module cards (I/irisOwnedApply.ts) | irisUnattendedApply, irisOwnedModule | no test written |
| private check removed from the write step only (I/irisCardApply.ts) | irisUnattendedApply, runCardApply | no test written; the earlier check catches the normal case |

- The first row matters most: it is the per-call permission gate. The gate function is tested, its production wiring isn't.
- Smallest correction: take the first three cases of `scratch/g2/g2scratch.test.ts`. They run in the existing harness; the mocked history service needs `openModuleId: moduleWriteTargetId`. The last four rows can be dropped.
- Closure: the first three mutants fail.

### E3 EDITORIAL, fix-in-this-PR or drop: `hybridIrisTools({ unattended: true })` has no production caller
- READ: only irisUnattendedTools.svelte.test.ts passes it. The app rewords the definitions in `loadAppData().definitions`.
- So the definitions half of T21 checks a path the app doesn't use. runCardApply ("the advertised tools expect no person to answer") covers the real one.
- Smallest correction: remove the option and point the test at `unattendedText`/`unattendedSchema`.

## The critical contracts

**1. Commit order: holds.**
- READ: every card kind runs its last checks, the write, `decide` and `flushSync` in one synchronous step under the lock that also covers a whole save. The result comes from a variable, not from the lock's answer.
- READ: cards start only from `pageReport` with `replied`, which is true only after `saveAndWait` answered `covered`. A run that stopped, failed or wasn't saved drops its facts.
- READ: nothing re-applies after a restart. A card in flight can't be applied twice (`applying`, the stored item's content, the live-run check).
- READ: a placeholder can't be written. The write step checks again, in the same step, that the character is loaded.
- Undo: character and module cards need a history that survives a restart; settings, personas and presets need room for the old value.
- EXECUTED: the PR's T13 and T23 over the real save loop pass. Without `flushSync`, T23 fails.
- EXECUTED, my test: with real store2 placeholders, one run edited one character and trashed another. Both stayed placeholders until the apply, other fields were intact, and both were offered for put-back.
- EXECUTED, my test: a module placeholder, reached through a placeholder character, was changed and its hold released.

**2. Permission gate: holds.**
- READ, writers of `auth`: `writeArm` has two callers, `createRun` and `editRun`, and both are called only from ScheduleRunCard's save. Reminders write arms without `auth`; delete and rebinding write null; a restore clears the arms. The arm is in a device-local file, so an import or a synced schedule can't bring it along. I found no path from a card, a plugin or a model's tool.
- READ: the server runner calls the loop builder without open folders, so `appData` is ignored in the tools, the registration and the gate.
- EXECUTED, my test: one character without "Always" and one private character with it, named by id and by name. Open, read, chat, search, field edit, delete, lorebook read and lorebook edit returned no content, no card was stored and nothing changed. The error texts don't name content.
- EXECUTED, my test: with the switch turned off during the run, the next call is refused and the earlier card stays with the permission reason.
- READ and covered by a test: "for this conversation" permissions don't count, because the run uses its own id as key. The open character gives nothing.

**3. Delete stamp: holds.** READ: stamp and private check use the same copy; a missing or different stamp leaves the card. The stamp test puts a character back through the real encoder and loads it again, with the volatile fields present.

**4. Nobody's edit is overwritten: holds.** READ: each kind compares the live value in the write step itself, after all waits. EXECUTED: two lorebook cards of one reply, the first deleting an entry above the second's: the second stays as "changed" and the list is intact.

## Other questions of the brief
- **Attended presses:** READ, the attended branches are the same checks in the same order. EXECUTED: 13 files, 334 tests passed.
- **Throw or hang in the runner:** READ, `pageReport` doesn't wait for it and catches a failed load; each card has its own catch. A load that never answers would hold later applies in this session, but not saving, the ledger or later runs. Their suggestions would stay as cards.
- **Warning and note:** match the code, including chats, modules, the open character and what needs no permission.
- **Reasons shown:** true for each path I traced. An unreadable state file shows "the permission for this is off, or the schedule was changed"; rare.
- **Required tests:** T1 to T25 exist, some in other files than planned. Of 14 mutants, 7 were killed by the PR's tests and 7 survived (E2).
- **Checklist items 1 to 7, 9 and 10:** done in the code. Item 8 belongs in the PR body.

## Maintainer questions
None.

## For the PR body (known limitations, one line each)
- The list in PLAN-schedule.md, "Risks and trade-offs", still fits.
- Checklist 8: the size checks before a run don't count the new [Note] lines until the note module was loaded once.
- Requests of all schedules now carry [Note] lines of earlier cards, also with the switch off, on Android and on the server.
- The first part of a run that later pauses loses its suggestions (PR 3).

## Evidence and artifacts
- Source copy made with `git archive` of the commit; uncommitted work in the worktree was not read. All tests ran there through `lightrun.mjs`.
- EXECUTED: the four new main test files, 90 passed; 14 mutants (`mut.log`); 3 of the survivors again with my test (`mut2.log`); my 4 cases, all passed (`g2s2.log`); the lorebook case (`lore.log`); attended files, 334 passed (`att.log`).
- My module case failed at first because the harness's mocked history service lacks `openModuleId`. With the production value it passes; it was not a defect.
- One run of mine was much larger than "a few files". I stopped it after about 10 minutes and use no result from it (`wide.log`).
- Not run: `pnpm check`/svelte-check, `localeParity`, the full suite, the app itself. Stamp time on a large live character was not measured by me.
- Scratch: C:/Users/yoonc/AppData/Local/Temp/risu-b715/irisched/scratch/g2 (`repo/` is the source copy; its node_modules link is removed). The repository was not changed.
