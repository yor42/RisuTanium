[EDITORIAL]
0efac2d4e4ca6c473f810f71e11cfb87d945cd02

## Summary
- All six contracts hold. I found no path that loses saved data, applies a card twice, applies one without a saved reply, bypasses a permission that was turned off, or leaves an entry that can't be removed.
- Three EDITORIAL findings: two missing test rows, where the behavior itself is right, and two comments that aren't quite true. None needs another review.
- Core rule: no to all three questions (saved data, leak or outsider, stuck app).
- **Not run:** `svelte-check`. The brief rules out pnpm, and the coder didn't run it either. The session's own run or PR CI must pass before the merge.

## Findings

### F1. EDITORIAL, fix-in-this-PR. No test covers "schedules turned off" when the cards are applied
- **Where:** `readArmAuth` in `pauseLanding.ts`, `snapshot.ok && snapshot.switchOn`.
- **EXECUTED:** with `switchOn` removed, all 26 rows of `desktopPauseCards.test.ts` still pass (mutant g7).
- **The behavior is right, EXECUTED:** with `runs.on = false` set in the second part, both cards stay with the reason `permission` and nothing changes (probe P1).
- **Steps:** the person turns scheduled runs off between the end of the reply and the apply. Rare; a longer run is normally stopped by the switch. **Loss today:** none. If this check is lost later, changes are made although schedules are off.
- **Correction:** one row in A5, like "the schedule switch turned off after the run went on", but with `stored.runs.on = false`.
- **Closure:** mutant g7 fails that row.

### F2. EDITORIAL, fix-in-this-PR. No test covers the `full` mark across parts
- **Where:** `draftsOfMember` in `irisCards.ts`, `full: read.full === true`.
- **EXECUTED:** with `full: false` there, `desktopPauseCards.test.ts` and `irisCardSink.test.ts` pass (51 tests, mutant g8). The sink test passes `earlier.full` in directly and never goes through the stored member.
- **The behavior is right, EXECUTED:** three suggestions, a refused fourth, then a pause. The landed turn has three applied cards and `full: true` (probe P2).
- **Steps:** a run reaches the card limit (3 by default), then asks. Occasional. **Loss if it breaks:** the reply doesn't say that suggestions were left out, unless a later part is refused one as well.
- **Correction:** one row that reaches the limit in part 1, suggests nothing in part 2 and expects `full: true`. In my probe part 2 also tried once, which sets the mark again and so wouldn't kill g8.
- **Closure:** mutant g8 fails that row.

### F3. EDITORIAL, fix-in-this-PR. Two comments aren't quite true
- `cardFacts` in `pauseLanding.ts`: "all from the entry, so it is the same after a restart". The cards and their epoch come from `given` when a later part passed them, and the ids come from the landing record. Suggested: "What applying the landed cards needs; nothing of it depends on the run's own loop."
- `RunCardFacts.readsEpoch` in `runCardApply.ts`: "The assistant's reads epoch when the run started". For a run that waited, it is the epoch of the first part that suggested, as `PauseCards.readsEpoch` says. Suggested: add that half sentence. The header comment there also has a short, badly wrapped line ("Runs apply one after").
- **Closure:** read the two comments.

## The contracts

| # | Result | Basis |
|---|---|---|
| 1. Stored entry | Holds. An entry with 507 KB of cards beside the largest file arguments (63,000 quotes) is 762,541 bytes, below the 1 MiB reader limit. It reads as `live`, can be answered, lands and is removed. The Node store drops `cards`, and `finish` gets a fifth argument only when there are cards | EXECUTED (P3, toolPauses test), READ |
| 2. Order | Holds. The apply hangs on a written pair, a non-empty reply and the first covered save, and `owed` is deleted before it runs. `exists` changes no card. The cards are still pending in the turn when the apply starts | EXECUTED (g3, g4, g5, P6), READ |
| 3. Permission | Holds. Every card reads the current arm by hash, the reading, the epoch and "Always" again. The earliest epoch wins. A changed assistant or a saved schedule is refused by `resumeCheck` before the run goes on | EXECUTED (g6, P1, A5 rows), READ |
| 4. Edited meanwhile | Holds. The shipped `fp` and `stamp` checks run in the write step. If the model repeats a suggestion after the person's edit, `fp` differs, so it is a new card and not a "repeat" | EXECUTED (A2), READ |
| 5. No reply | Holds for all seven endings and for a deleted conversation | EXECUTED (A3, g3), READ of every `finish` caller |
| 6. Server | Holds, also without `&& !serverFolder` in `wantsAppData`. With only that edit, "a part that goes on with a server folder is offered none" passes. With `suggests = true` as well, it fails | EXECUTED (g9, g10), READ |

On 6: with only that edit, the older row "the server runner gets none of these tools" fails, as it should. It and the `wantsAppData` pin in `advertisedForAppData.test.ts` are part 4's to change. A *first* part on a server may then suggest; if it pauses, those suggestions are dropped, because `pausedCards` isn't set there. The plan already hands this to part 4.

## The other points of the brief
- **Moved early returns in `irisCardSink.ts`:** no change for runs without earlier parts. The order of the refusals is the same, and the set of earlier texts is empty. READ; the existing sink tests pass.
- **`turnBudget` applied twice:** it changes nothing, since the inner result is always above 0 and within the hard limit. The inner call is needed: without it, "no limit" (0) stays 0 and lifts the new limit. The A7 row fails then (mutant g1). EXECUTED.
- **Who gets the smaller size limit:** only desktop runs that may ask or go on, and only when the turn limit is above about 1 MiB or off. The default is 256 KiB. READ.
- **A throw or hang in the apply:** a rejection is caught, and a hang doesn't hold the landing (h3). An apply that throws at once is caught, too, and the entry is removed (P5). A hang inside the shared apply queue would hold later applies, as it already does for ordinary runs. EXECUTED, READ.
- **The apply isn't blocked by its own run:** `produce` ends the run before the landing, and neither a run nor a waiting call registers as a busy action. READ; the A1 rows go through the real checks.
- **Text:** the removed key has no user left in `src` or `docs`, and `localeParity` passes with all eight files. All changed application files keep their CRLF line ends.

## Checklist

| # | State |
|---|---|
| 1 | Closed. A9 compares with one cut of the whole reply for the same turn, 40,000 characters over a 16 KiB limit |
| 2 | Closed. The A7 row fails without a working size limit (g1) |
| 3 | Closed. Both lines are pinned exactly |
| 4 | Closed. Applying after the notices fails the "report that fails" row (h1) |
| 5 | Closed. A note without the drafts fails three rows (h2) |
| 6 | Closed. The later part suggests with app data, and g6 fails it |
| 7 | **Open.** The PR body draft has no known limitations yet |

## For the PR body
- The line from checklist item 7, plus the plan's six limitations.
- **Correct one of them.** The plan says that if the turn limit is lowered below the size of the waiting cards, the reply's text can be cut to nothing and "the cards stay". They are in fact applied (P4: empty text, card applied). Better: "the reply's text can be cut to nothing; the cards are kept and applied."

## Checks of the coder's report
- The counts and mutant results that I repeated match, including M8 with 20 applies instead of 1 and the note that the plan's "new runner" row can't kill it.
- It says that no test covers "schedules off" in `readArmAuth`. That is F1. F2 isn't in the report.

## Maintainer questions
None.

## Evidence
Everything ran in a scratch copy made with `git archive` of the commit, through `lightrun.mjs`, with `--maxWorkers=2` and `NODE_OPTIONS=--no-experimental-webstorage`. The copy's `src` was identical to the worktree's, apart from my probe file.

| Run | Result |
|---|---|
| The eight changed or directly affected test files | exit 0, 219 passed |
| localeParity, nodeRunnerContinue*, nodeRunnerPause, unattended*, ScheduleRunCard*, irisCardApply, scheduleModuleGraph | exit 0, 18 files, 276 passed |
| Six probes (P1 to P6) | exit 0 |
| 15 mutant runs: g1 to g11, h1 to h4 | 12 fail for the stated reason; g7 and g8 survive (F1, F2); g9 is the control for g10 |

**Not checked:** `svelte-check`, the app itself, the effect of the note on a real model, and whether the base fails the new tests (the coder's log only).

The worktree is still at the reviewed commit. Two uncommitted record files are there that aren't mine: `STAGE_HANDOFF.md` (changed) and `WINDOWS-ROWS-pause.md` (new).

## Artifacts
In C:/Users/yoonc/AppData/Local/Temp/risu-b715/irispause/scratch/g2: `mut.py`, `mut2.py`, their `.out` files, one log per mutant, `base.log`, `wide.log`, `probe.test.ts`, `probe.txt`, `probe.log`. I removed the source copy and its link to `node_modules`; the shared `node_modules` is intact.
