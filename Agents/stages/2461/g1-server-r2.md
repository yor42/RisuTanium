[EDITORIAL]

# Gate 1, round 2, short re-check: a schedule on the server changes characters and settings (#2461 part 4)

Plan: reports/plan-r3.md. Source: worktree irissrv at 76085744c, no code changed. S = src/ts/process/utility/schedules.
"Point 1 to 6" are the numbered lines under "Exact lines for lane A", S/runCardApply.ts.

## Summary
- F1 is closed. I put the plan's exact lines into a scratch copy and ran them: a stop writes nothing, a clear "off" and the desktop behave as before.
- Two small editorial findings are left, one about the tests for points 5 and 6 and one about the 45 seconds. Neither needs another review round.
- Recommendation for S/runCardApply.ts: keep points 3, 4 and 6, drop point 5.
- Core rule: no saved data at risk, no key leak, no outsider gains power, no stuck app. No new-risk holds, no Maintainer questions.

## 1. F1 and its closure conditions

| Condition | Result |
|---|---|
| 1. No clear answer: stop, write nothing | Closed, executed. Stops at `readAuth`, the "Always" list, the character's load, the save lock and a failed write leave no `left` and no change (probes A, C, D, F, G, H). A later good pass applies the rest (A) |
| 1. Clear "off" unchanged | Closed, executed (B): the reason `permission`, also on the unchanged source |
| 1. Desktop unchanged without `halt` | Closed, executed (J, K, L, and all 30 shipped tests of runCardApply.test.ts): same reasons, no extra permission read |
| 2. Lines listed for lane A | Closed. The count is right: 22 added, 2 changed, plus two header sentences |
| 3. `restoreGen` of the pass's own list | Closed by reading. The server calls a record `deliver` only when its header's number equals the listing's (`classifyRecord`), so the record's own number is the same one. `outboxRead` doesn't use the host's cache either |
| 4. Tests and mutant | Closed: T12, T30, T31 and the first new mutant. See E1 for a gap in the new lines |

One write can still happen after a stop, and only if point 5 is dropped: the mark "no longer possible" on a card whose target is gone. The plan already lists this for a frozen page, and any other page would write the same mark.

## Findings

### E1. EDITORIAL, fix-in-this-PR: no planned test notices when point 5 or point 6 alone is missing
T30, second row (45 s pass while card 2 loads its character) passes with either line removed, because the other one catches it. It fails only with both removed. I ran this shape as probe F. The mutant table names neither line.
- If point 5 is dropped as recommended, that row covers point 6. Add the mutant "`stopped()` left out of `check`" with T30, second row.
- If point 5 stays, two rows are needed: the target is gone when the load ends (G), and the take runs out in the wait for the save lock (H).

### E2. EDITORIAL, fix-in-this-PR: the 45 seconds start before all later records are read
- **What happens:** step b takes the record, step c2 then reads the body of every later record, and step e stops when 45 s have passed. The bodies are kept for one pass only, so the next pass starts over. On a link where reading them takes longer than 45 s, no pass gets past step e.
- **Steps and likelihood:** rare. About 100 or more waiting runs, opened over a slow connection (about 0.4 s for each request).
- **Loss:** none. The changes wait until the page is opened on a faster link, and the bodies are downloaded again every 15 s meanwhile.
- **Fix:** read the later bodies before step b. They never change once stored, so they don't need the take. Or renew the take after c2.
- Without the fix, one line under the known limitations is enough.

## 2. Which of points 3 to 6 are needed (advisory)
All lines are correct as written. A dropped connection hits one of roughly six requests per card.

| Point | What it is for | Recommendation |
|---|---|---|
| 3, the return on `stopped()` | F1 itself | Keep, required |
| 3, asking again after `failed` | The connection drops during the character's load or the write, or another page saved just before the write. Occasional. Without it the card says "couldn't be applied" and the record is gone | Keep |
| 4, the "Always" list | The drop hits that one request. Less common, but A13 promises it, and without it the text wrongly says the permission is off | Keep. If lane A wants fewer lines, delete it and extend the condition of point 3 to `left === 'permission' && !revoked`. That catches a drop that lasts until the next request |
| 5, before `apply` | Only the "no longer possible" mark described above | **Drop**, 3 lines. Widen the existing limitation by a few words |
| 6, inside `check` | The page freezes between the permission and the write while another page applies the same card. Rare, but it prevents a character being created twice, and it changes only one line | Keep |

Result: about 19 lines added instead of 22.

## 3. New in r3: `free`, 45 s, `restoreGen`, `outboxConsumeAt`, unreadable
By reading, none of them loses a change or makes one twice in normal or occasional use.
- **45 s in the page, 60 s on the server:** the page counts from when it sent the request, so it always stops first.
- **`free`:** sent only while the page has written nothing for that record. If it overtakes the page's next take on the network, the page may believe it still holds the record. The renewal before each card settles that before anything is applied.
- **`outboxConsumeAt`:** the server refuses it after a restore, as today. The record leaves only after a renewed take and a covered save.
- **`before` in step h:** right. The save request adds its own mark, and `saveAndWait` waits for that one, as in S/checklistIntake.ts.
- **Unreadable:** the two codes named in step 11 are exactly the server's clear refusals. A disk error answers 500 and counts as `lost`, but the whole listing fails then too, as today.
- **Kept for good:** only with a damaged "Always" file (listed as a limitation, rare) and in the case of E2.

## 4. E1 to E3 of round 1, texts, tests
- Round 1, E1: closed. The text and the limitation name greetings and the preset's prompt template. `ownedBeforeFacts` does hold the whole template list, so the sentence is right. T34 covers both.
- Round 1, E2: closed. T1 now has a closed character set to "Always", and one without it that is refused.
- Round 1, E3: closed. The limitation is there, L2 names its case, the v0.1.6 premise is corrected.
- Texts: the five new strings say what happens and what is lost, in the app's usual wording. No change needed.
- The other new rows and mutants fit their purpose. T32 can pass before and after, as a guard should: its cases passed on the unchanged source (B, J, K, L).

## 5. Lane A's conditions
- **Guard test: met.** T32 covers the desktop and T9 with T32 the clear "off". Two of its mutants were run and are killed: asking again without `halt` (K), and returning without a reason (B, J and two shipped tests).
- **One place for the retry: met.** "When the cards stop" says what is written, when the rest is tried again, and what the cards are otherwise.

## Rebuttals and Maintainer questions
None. All findings of round 1 were marked ADDRESSED, and I agree.

## Non-blocking improvements
- Two callers can wait for the same intake pass, and the second then gets an empty list. `startCards` should ignore an empty list, or it replaces a newer one that is waiting. As with summaries and checklists today, call it only when there are records.
- "When the cards stop" could add that a record that `stays` has no 15 s timer and waits for the usual triggers.

**Simpler path (advisory):** none found beyond dropping point 5.

## Evidence
**Executed** in a scratch copy of 76085744c outside the repository, shared node_modules, `NODE_OPTIONS=--no-experimental-webstorage`, through lightrun.mjs, `--maxWorkers=2`:

| Run | Result |
|---|---|
| Plan's lines added: runCardApply.test.ts, and g1r2.test.ts (its 30 tests again plus 12 probes A to L) | exit 0, 72 passed |
| Unchanged source, probes only | 4 passed (B, J, K, L), 8 failed (A, C to I), as expected |
| Eight removals or changes, one at a time (mut.out) | each fails at least one probe; no5 fails only G, no6 only H, F needs both removed |
| Shorter variant: point 4 folded into 3, point 5 dropped | fails C and G only: the two differences described in section 2 |

The rig fakes the save lock and the toast host. `stopped()` was a flag in the probes; the 45 s clock, the take and the intake don't exist yet and were only read as a plan.
**Read:** S/runCardApply.ts, S/checklistIntake.ts, S/summaryIntake.ts, S/nodeIntakeHost.ts, `readBody`, server/node/scheduleOutbox.cjs and its routes, src/ts/iris/irisCardApply.ts, irisCardLive.ts and irisCardFacts.ts, `withCurrentTree`, commitWait.ts, `readGrantsOf`, `snapshotInStateFile`.
**Not checked:** types, a build, a running app.

## Artifacts
C:/Users/yoonc/AppData/Local/Temp/risu-b715/irissrv/g1r2probe/: patch.py, mut.py, mut.out, g1r2.test.ts, patched.ts, run1.log, base.log, fold.log. The scratch copy was deleted, its node_modules junction first. No repository file was changed.
