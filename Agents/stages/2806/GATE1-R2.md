[EDITORIAL]

# Gate 1 round 2, plan-r2 for #2806

Read: worktree `syncrevert` at `eb553ba2647822e92cfc148023772261c9be85cd` (clean), plan-r2, plan-r1 (diff), gate1-r1, ENGINE-FACTS. Source reading only; nothing was built or run, as the brief orders.

## Summary

- S1 is closed. The walk through the source ends in a finished Sync, and later Syncs ask nothing.
- I found no single failure in which removing the expected receipt lets a lost restore go up without a question. The cases that remain need two failures and stand in risk 4.
- Four editorial findings. E1 to E3 are test corrections for the coder's checklist, E4 is one sentence and one line in the PR body. No design change, no maintainer question.

## Findings

### E1. EDITORIAL (fix-in-this-PR): the order "entry first, then remove" has no test and no mutant

- r2 makes the removal in step 6 of `findReverted` safe only because the entry of step 5 is already durable (I6). T16 of r1, the only test that ended a run at `heldSide`, was dropped, and no mutant swaps the two steps.
- If the code removed first and `heldSide` then threw or the app ended, the next Sync would find no expected receipt and `tableT` would answer `push`: the silent upload this ticket is about.
- The plan's text has the right order, so this is a test gap and not a design fault.
- Correction: a variant of T1 that ends at `before:heldSide` (the fake has that crash point) or lets `heldSide` reject once. Expect: expected receipt still there, no new root, the next Sync asks. New mutant M20, "removal before the entry is written", killed by it.

### E2. EDITORIAL (fix-in-this-PR): two fixtures must be more exact, or the test does not prove its rule

- **T6 / M8.** The table says only "pull, edit, Sync". If the edit is a chat, this PC's own root names the same `side.plugin-safe-ls` oid as the pulled root, and M8 (target from the pull) survives. The edit must be a plugin write into that store, as S6 says ("with the uploaded value").
- **T18a variant / M15.** The entry's `at` must differ from the store's present value, and so must its `target`. With `at` equal to the present value the store is `broken`, not `changed` (`heldStateOf`); the run then writes it back at its end and releases the entry (`writeBackOne`), and "entry unchanged" fails against correct code.

### E3. EDITORIAL (fix-in-this-PR): the new `false` answer of the write-back has no test

- Stage 1 caller 2 says that a `false` from `settleBrowserSide` keeps the entry. T13 tests a refused flush only at W2. M11 removes the arming as a whole; a write-back that settles, ignores `false` and releases anyway survives every named test.
- Correction: one test beside the existing "search vectors whose flush fails keep the entry" (`syncHeld.test.ts`), with `flushForage` rejecting for Iris. Expect `broken`, entry kept, and released by the next run once the flush works.

### E4. EDITORIAL (known-limitation, plus one sentence): two small statements

- **"With the flag the answered store is uploaded, `now === target` from then on"** is true only until the next plugin write. If the removal keeps failing, that write raises the question again, once per write; each answer still ends its run. This needs a lost restore and a marks database that can be read but not written, so it is two failures. Correct the sentence, and apply the T9 row's "last Sync uploads without a question" to the main case only, not to the variant.
- **A write-back that restored the store but could not settle it** answers `broken`. `withWriteBack` closes the page (`finishLanded`) only for `restored`, so the app keeps running over a store that was replaced beneath it. On main a browser store that was restored always closes the page.
  - Steps: a held store, a successful write-back, then a refused flush in the same run. Rare.
  - Loss: none silently. The entry stays, so if the running app writes old values into the store, the next Sync asks.
  - One line in the PR body is enough. Closing the page in this case too would also be right, if it costs little.

## Answers

**1. Is S1 closed? Yes.** Walk for a store or the marks store whose flush always rejects, or a receipt that cannot be written:

1. First run: `landedPhase` writes the stores, W2 answers `replace-failed` and counts nothing (`countFailures` false). The page is marked as landed, so the app must be restarted.
2. Recovery 1: `judgeItems` rewrites the side started last and leaves the others at their target. W2 fails; `pullItemFailed` counts 1 (`fail_item` accepts a side). `finishFromStage` returns the plain stop.
3. Recovery 2: the count is 2, `mixed` is empty, the offer is `keep-mine`, `recovered` asks `worn`.
4. The answer run recovers once more and arrives at `worn` again. The question's key does not contain the counts or the items, so the answer stands.
5. `keepMineOverPull`: files are flushed, the browser sides are tried and their answers ignored. `heldAfter` leaves no entry for a store at its target. The push goes over the landed pull and ends `pushed`.
6. Next Syncs: `armReceipt` removed the expected receipt on every failure, so step 2 of `findReverted` answers `false`. A plugin write is an ordinary push. When IndexedDB cannot be opened, localforage writes, removes and reads the mark through its fallback driver, so the result is the same.

Each failed recovery also needs an app restart (`endStoppedReplace`). The PR body's line for risk 3 should say "after two more Syncs, each after a restart".

**2. Removal and the check once per run.** No single-failure order found.

- *Every failure of `armReceipt`.* At W2 the pull stays pending and the next recovery judges and arms again. In the write-back the entry stays. In "Keep mine" the state is R14: it needs the earlier failure and then a power cut.
- *Step 6 after step 5.* The entry is durable in the record; the removal may be lost and is then repeated.
- *Step 6 at the target.* The receipt can be absent there only after an abnormal end between two batches. A later power cut would be the second failure (risk 4). An orderly restart must not produce this state; row W3 decides that, and with the plugin write before the Sync it can now show it.
- *Once per run.* Inside one run the page does not lose its localStorage, so a second check could only find what the first found. The ways back into `tables()` (`settleStores`, `settleOwed`, `afterBroken`, a dropped pull) either have had the check or run it for the first time. `settleOwed` publishes the pulled root's own content, so the target does not change.
- *Pending pull.* Step 1 skips it. A landed pull does not publish this PC's stores, a dropped one goes on to `tables()`.
- *Base root not in the view.* No entry is written, but a reverted store makes this PC differ, and every relation other than `own` then asks.

**3. Can arming over a half-written or reverted store hide it later? No.**

- *Half-written:* it is the side started last, so `heldAfter` gives it an entry, and the begin records that in the write that consumes the pull. The check never touches an entry. If the arming's batch is lost later, the value is neither `at` nor `target`, and the question comes.
- *Not yet written (still at its old value):* it is published as this PC's data, which is what the person chose. The new base's root then names that value.
- *Reverted to a third value:* it is a `mixed` item, so the question names it before "Keep mine" is possible.
- *Whole:* the arming is true.
- If the upload does not follow (declined, or stopped before the begin), the pull stays landed and the next recovery writes and arms again.

**4. `pullCommit.test.ts` backends: ACCEPTED.**

- Both objects begin with `...world.a.sides.backends`, so they inherit the member.
- The first run fails at the clear, before W2. The second stops with `changed` before the commit.
- A search of `src` finds no other hand-written backends that pull.
- The two snapshots of localStorage that r1 named are not affected: one pulls only Iris, the other stops before the commit.

**5. Tests and mutants changed in r2.** By reading:

| Item | Result |
|---|---|
| T23 (i), (ii) / M16, M17 | Dies. In (ii) the write of the mark succeeds and its flush rejects, so M17 leaves an expected receipt and the plugin write asks |
| T24 / M18 | Dies |
| T9 variant / M19 | Dies: the answer would end in the same question. See E4 for its last clause |
| T9, T3 (R6) / M10 | Dies |
| T11, T18b / M9 | Dies |
| T15 variant / M4 | Dies, provided MCP tool calls is the side started last, as the plan says. `SYNCED_SIDE_IDS` has that order |
| T6 / M8, T18a / M15 | Only with the fixtures of E2 |
| Order of steps 5 and 6; `false` in the write-back | No test: E1, E3 |

Dropping M13, T17 and the malformed part of T19 is right. Dropping T16 is right for "ended after"; "ended before" is the case that matters (E1).

**6. Titles.** True in all three cases. The question comes only when the value differs from the target, so "differs from the synced copy" always holds. "May be older or incomplete" covers the reverted and the half-written store and claims nothing for one changed since. The store names fit the sentence ("This PC's copy of plugin settings"). When the whole copy is gone, the option text still says "The synced copy is no longer available.", which does not contradict the title.

## Maintainer questions

None.

## Simpler path

None found beyond r2. Removing the receipt already took away one write path, the question loop and two tests.

## Not checked

- No test, build, app or power cut. Which mutant dies was judged by reading.
- The shipped WebView2 and Android WebView, LevelDB's log switch, and the webview's shutdown after "Restart now" (row W3).
- Round 1's accepted parts were not repeated, except where r2 touches them.
- The seven translations.

## Artifacts

This file only.
