[EDITORIAL]
Commit read: 76085744c181047519f18bb7ae979a108a600302 (clean except the three untracked irispause records; the plan there is identical to plans/PLAN-pause.md)

## Summary
- The design holds. I found no path that loses saved data, applies a card twice, applies one without a saved reply, or leaves an entry that can't be removed.
- Five findings, all EDITORIAL: two required tests are worded so that they can't do their job (E1, E2), one existing test breaks and isn't named (E3), one start order must be fixed in words (E4), one wiring has no test (E5).
- Each is a sentence in the plan. The plan needs no second review; Gate 2 checks the five closures.

## Findings

### E1. EDITORIAL, fix-in-this-PR. T15 fails against a correct build
- **Claim:** "same text and cards through an ordinary and a paused run give equal text".
- **EXECUTED** (scratch, real `boundAssistantTurn`, `fitTurnSteps`, `irisCardsMember`, 64 KiB limit, text over the limit): the two texts differ. The landed turn always keeps the asked call's step, which `fitTurnSteps` never drops, and its id has another length. Those bytes come off the text. With a text under the limit the test passes but proves nothing about cutting.
- **What does hold, EXECUTED:** cutting at delivery and again at the landing gives exactly the text of one cut of the full reply, and the turn stays within `turnBudget`. So scenario 7 is fine; only the test is wrong.
- **Correction:** T15 compares the landed text with one cut of the full reply for the same landed turn (same id, steps and cards), with a reply over the limit. A9's "the text is as long as in an ordinary run" becomes "cut only by what the turn holds".
- **Closure:** T15 has a reply over the limit and passes on the build.

### E2. EDITORIAL, fix-in-this-PR. T10 as worded doesn't kill M15
- **READ:** without the sink's limit, cards that stay within it are stored the same way. "Cards up to the limit" therefore passes with and without M15. Only a suggestion beyond 508 KiB shows the difference: `create` answers 413 and the question is refused.
- **Correction:** with the turn limit off, T10 suggests up to the limit and then one more. The extra one is refused with the size text, `full` stays unset, the question is stored, reads as `entry`, and lands.
- **Closure:** M15 fails T10.

### E3. EDITORIAL, fix-in-this-PR. A pinned test breaks and isn't in the plan
- **READ:** `src/ts/process/utility/tests/advertisedForAppData.test.ts` pins the source text `const appData = wantsAppData ? await loadAppData(run) : null`. The plan gives `loadAppData` a second argument. **EXECUTED:** the new line doesn't match the pin; the file passes on the base.
- irissrv changes the pin one line above (`wantsAppData`), so the two PRs also meet in this file.
- **Correction:** add the file to "Expected files" and to "Merging with irissrv". Update the pin to the new call; don't loosen it. Pinning `suggests` there as well is a cheap second guard for A10.
- **Closure:** the file passes and still names the exact call.

### E4. EDITORIAL, fix-in-this-PR. Say that the apply starts before the notices
- **READ:** in `createPauseLanding`, the `owed` closure awaits `deps.report`, and its rejection is only logged. An apply placed after that await never starts when the report fails, and no later landing starts it, because `owed` was already cleared.
- **Steps, likelihood, loss:** the run had a refused call or an outside server, and the report throws. Rare. The cards stay pending without a reason and can still be applied by hand.
- Also, `noticesOf` answers null when there is nothing to show. `owed` must then still be set for the cards alone.
- **Correction:** one sentence in stage 6: "The closure starts the apply first, then shows the notices; it is set when either exists."
- **Closure:** one row in T12 or T14 with a `report` that rejects; the card is still applied.

### E5. EDITORIAL, fix-in-this-PR. Nothing tests that the note is sent
- T8 tests the pure `continuationNote`. If `continueRun` never passes the drafts, no listed test fails, though A6 says the model is told.
- **Correction:** T1 or T7 also checks, through the rig's `userTurns(2)`, that the second request holds the block. Mutant: `userText` without the drafts.
- **Closure:** that mutant fails.

## The seven scenarios

| # | Result | Basis |
|---|---|---|
| 1. Entry too large | Holds. Arguments at most double when stored as a string (EXECUTED for quotes, backslashes, control characters, lone surrogates). Largest sum 256+64+28+16+512 = 876 KiB; the summary adds under 5 KiB. Cards are nested as an object, so they aren't escaped again. At most 10 cards, so the 4 KiB margin covers numbering, `v`, `full` and the epoch | READ and EXECUTED |
| 2. Twice, without a reply, or reset | Holds. `importScheduledPair` answers `exists` and writes nothing when either turn is there. The apply hangs on `written.ok`, on text, and on the first covered save; `owed` is deleted before it runs and is lost with the page. Every gap when the app closes leaves pending cards or a "cut off" landing | READ |
| 3. Choices made later | Holds. A saved schedule changes `updatedAt`, so `resumeCheck` refuses. At the landing, `snapshotInStateFile` returns the current arm only if its hash matches, and null with schedules off. `applyOne` reads the epoch and "Always" again for each card. Keeping the earliest epoch can only leave cards, never permit one | READ |
| 4. Edited meanwhile | Holds. The shipped `fp` and `stamp` checks run in the write step, however long the wait was | READ |
| 5. Landing paths | Complete, see below | READ |
| 6. Server | Holds before and after `&& !serverFolder` goes. A part that goes on: `suggests` is false, so no propose tools, no sink, no `cards`. A first part that pauses: `pausedCards` isn't set, so the entry gets no member. This matches irissrv's plan r2, which asks for exactly this condition | READ, INFERRED for the merged state |
| 7. Text or steps cut more | Holds, see E1 | EXECUTED |

**Callers of `finish`** (my own search): two, `deliverFinish` and `endWaiting`. `deliverFinish` is fed at four places: `endStopped`, `runResume`, `runDenied.land` and `continueRun.land`. The plan covers all of them. Only `continueRun.land` and `endStopped` can know more cards than the entry, and both pass them.

**One doubt I followed and dropped:** the apply refuses while a run of the conversation is live. `produce` ends the run before `deliver`, and `finish` itself waits until the conversation is free. So the apply isn't blocked by its own run.

## Tests and mutants
- The R tests can fail on the base for their stated reason, except T15 (E1).
- Mutants: M15 needs E2. The others are killed by the named test, as read. M17's two runs are sound: with only irissrv's edit `suggests` stays false, and with M17 the propose tools appear.
- M11 must also cover `pausedCards` answering this part's epoch instead of the earlier one. T6's row "off and on again" kills it, if a later part with app data ran in between; the row should say so.

## For the PR body
- If another run of the same chat starts, or you send a message there, right after the landing, cards not yet applied stay with the reason "busy". Ordinary runs do the same. Occasional; Apply by hand works.
- The plan's six known limitations are correct and proportionate. None blocks.

## Simpler path
None found. Writing each part's cards to the entry first would avoid the extra argument of `finish`, but adds a write and a state. Dropping the equal-draft test would let a repeated "add" be applied twice.

## Maintainer questions
None.

## Checked claims
- `git tag --contains 4ff6a634c` prints nothing. 5c72b686f, 038304591 and 85fd31b75 don't contain `toolPausesFile.ts`. The local tag `v0.1.4` points at d101452e9, as the plan says. EXECUTED.
- No code that sweeps `consent/`: searched in the current source only, not in the three releases.
- Not checked: that the three releases keep `irisCards` on a turn (part 2's record), and the note's effect on a real model.

## Evidence
- `lightrun.mjs node node_modules/vitest/vitest.mjs run` on `advertisedForAppData.test.ts` and `desktopPauseLanding.test.ts`, `--maxWorkers=2`, base unchanged: 2 files, 41 tests passed, exit 0.
- Scratch test for E1 and E3 with its own config: 2 tests passed, exit 0. A first try without that config didn't load the file (exit 1).
- No plan code exists yet, so no reproducer or mutant was run.

## Artifacts
In C:/Users/yoonc/AppData/Local/Temp/risu-b715/irispause/scratch/g1: `size.mjs`, `cut.test.ts`, `vt.config.mjs`, and possibly a `.vite` cache folder. The repository is unchanged.
