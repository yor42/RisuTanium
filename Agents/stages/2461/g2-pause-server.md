[EDITORIAL]

# Gate 2, round 1: paused runs on a server keep and make their suggested changes (#2461 part 5)

Commit read: 9abfa10e0 against ad76e2ef8. Worktree clean before and after. S = src/ts/process/utility/schedules, N = server/node.

## Summary
The code does what the plan and the checklist say, and no more. I found no way to lose, block or duplicate a waiting call or a reply because of cards, and no way to make a change twice or after a run without a reply. The three questions of the core rule are answered no: saved data, a key or an outsider, a stuck app. One comment is untrue; that is the only finding.

Not covered here: types (`pnpm check` is left to CI by the brief) and the rows L1 to L8 in the running app (the session's).

## Findings

**F1. EDITORIAL, fix-in-this-PR. The new comment on `CREATE_REQUEST_BYTES` in S/schedSteps.ts is untrue.**
- It says: "The server's limit of a create or again request of a waiting call without its cards."
- The server has no such limit. `REQUEST_LIMIT` in N/schedulePauses.cjs is 784 KiB for the whole body, with or without cards. The changed test "the create and again routes take the suggestions beside the call" posts 770 KiB without cards and gets 200.
- What holds: it is the runner's own budget. `withEntrySteps` fits the steps to it before the cards are added, so a call within it still fits the server's limit with the largest cards, and it is the whole limit of an older server.
- Why it matters: a reader who trusts the comment could raise the constant together with the server's limit, which checklist item 2 forbids.
- Closed when the comment says that. For example: "What a create or again request may take without its cards: with cards of `PAUSE_CARDS_BYTES` it then still fits the server's limit, and without them that of an older server."
- No behavior changes, so no new Gate 2 is needed.

## The four contracts

**1. The waiting call.** Holds.
- `readPause` checks `cards` only for its shape. A malformed one answers 400, one over 512 KiB answers 413, and `orWithoutCards` asks once more without them for both. Other refusals (409, 5xx) are not repeated there.
- A lost answer is safe in each mix. With cards stored, the repeat gets `exists`. With the bare call stored, the repeat with cards is refused again and the bare one gets `exists`. On an older server that drops the member, the comparison is made without it.
- `validEntry` doesn't look at `cards`, and `finish` reads them again with `readCards`, so bad cards on disk can't make an entry unreadable or stuck.
- P2 sends the largest call and cards through every step of a real server, with the file under 1 MiB after each.

**2. The second record in `finish`.** Holds.
- The answer is the reply append's. `appendCards` has its own catch, runs only after a 200 and awaits nothing.
- The entry is removed after both, as before. Every refused finish returns before the first append.
- The branches `exists` and `absent` write no cards, so a repeat can't bring back a record that a page removed.
- If the server stops between the two records, or the reply's directory sync fails with 500, the reply is kept and the cards are lost. This is in the plan's list.

**3. Blob `v: 2`.** Holds.
- `v` follows `hasBody`, which `finish` allows only from `continuing`.
- The new page skips `holdRunCards` and `applyRunCards` for it. Main's reader needs `v === 1` and answers null (the coder's log agrees; I read the base code).
- An older server's outbox refuses such a record or lists it as unreadable. Neither applies anything.

**4. cardsIntake.ts.** Holds.
- Both kinds share the take, the proof of the tree, the store, the renewed take, the covered save and the removal.
- For a v2 record found again after an uncovered save, the cards are already on the turn, so they are not stored twice.
- A v2 record is passed over in `triedCards` after the checks that hold a chat, so it never overtakes a card and doesn't weaken the order inside its chat.

## The other checks

**1. Scope.** The diff matches the plan's file list.
- A run that never pauses: `deliverNode` and `postCards` are unchanged. The only change is the sink limit of a schedule set to ask, which the plan lists.
- Desktop: `deliver` keeps its call, because `cards` is undefined without `nodeRunner`. The desktop files changed in comments only.
- N/runnerWriteGuard.cjs is unchanged.

**2. `deliver`.** The text is cut with the cards on the turn, with the same function and reserve as `deliverNode`. The second cut runs only when no text is left. The cards posted are the same ones, from the same call.

**3. Tests.**
- The reasons for the 38 base failures in work/base.log match the coder's report. P9 fails on base at the missing "Suggested earlier" note, before the plan's stated reason is reached; both have the same cause.
- P7, P8 and the second row of P13 pass on base and are labelled as such.
- P1 to P19 prove their scenarios. Two gaps that no required row names are under "Non-blocking improvements".
- P20: I ran desktopPauseCards and desktopPauseLanding, unchanged and green. P21: I read the logs and didn't run it again. The 0.1.6 page importing replies beside a cards record was not run by anyone (inherited from part 4, and the coder says so).

**4. Comments, readme, commit message.** All changed ones were read against the code. True, except F1. The header of N/scheduleOutbox.cjs names the new producer, as checklist item 3 asks.

**5. Texts.**
- The new English sentence is true for a run that waits and for one that doesn't, and it is plain. The seven translations say the same.
- The removed key and its test id have no use left in src, server or docs. No other text says that a paused run changes nothing.

**Checklist items 1 to 8:** done, item 2 except for the wording of F1. Item 7 is a line for the PR body.

## Known limitations (PR body, no action)
The plan's list and checklist item 7 are right. One more, from reading only:
- Steps: a paused run's reply is so long that it is cut at the turn limit (256 KiB by default), and its turn also holds a report of outside servers. The cut doesn't count that report, so the page may find no room for the cards and drop them.
- Likelihood: very low. Loss: that run's suggestions; the reply stays. An ordinary run has the same case since part 4.

## Non-blocking improvements
- My mutant X9 survives: the sink's size limit left out for a part that goes on. Only a first part is tested (P12). If it broke, a later question would be stored without its cards. A second row in P12 would pin it. No cost to users.
- My mutant X10 survives: the desktop reply cut with its cards too. Nothing pins the desktop's cut. It shows only for a reply near the turn limit.

## Maintainer questions
None.

## Evidence
Executed, in a scratch copy of 9abfa10e0 made with `git archive`, through lightrun with `--maxWorkers=2`:
- Ten test files: schedulePausesServer, nodeRunnerCards, nodeCardsIntake, nodePausesContinue, cardsRecord, toolPauses, runCardApply, desktopPauseCards, desktopPauseLanding, advertisedForAppData. Exit 0, 326 passed. (Two earlier starts failed only because the copy lacked `patches` and a fixture.)
- 15 mutants of my own, each restored afterwards. 13 killed, 2 survive:

| Mutant | Result |
|---|---|
| X1 entry not removed after the finish | killed, P4, P7 and older rows |
| X2 key attempt 10 | killed, P2, P4 to P8 |
| X3 `createdAt` from `expires` | killed, P4 |
| X4 second request also after a 409 | killed, P3 |
| X5 landing hands over the entry's cards only | killed, P9, P10, P11 |
| X7 v2 record never removed | killed, P14, P15 |
| X8 v2 cards never stored | killed, P14, P15 |
| X9 sink limit only for a first part | survives |
| X10 desktop text cut with the cards | survives |
| X11 further question drops the earlier cards when reading is off | killed, P10 |
| X12 request limit 16 KiB lower | killed, P2 and the route row |
| X13 `again` keeps the old cards | killed, P1, P4, P10 |
| X14 the next part doesn't start from the earlier cards | killed, P9, P10, P11 |
| X16 no second cut | killed, P13 |
| X17 paused cards take the epoch of now | killed, an existing desktop row |

By reading only: the four contracts where no test is named, main's page code, the translations, the coder's mutants M1 to M19 (not run again) and the compat logs.

## Artifacts
C:/Users/yoonc/AppData/Local/Temp/risu-b715/irispsrv/scratch/g2: head (the copy; its node_modules junction is removed), mut.py, mut.txt, mut-*.txt, head.txt, tests-g2.diff, e.txt. Nothing in the repository was written.
